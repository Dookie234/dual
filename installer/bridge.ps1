<#
  claude-codex-bridge : a tiny MCP server (stdio, JSON-RPC 2.0) that lets
  Claude Code and Codex CLI talk to each other.

  Tools:
    ask_codex   - run Codex (codex exec --json) and return its full activity + answer
    ask_claude  - run Claude Code (claude -p stream-json) and return its full activity + answer
    bridge_log  - read the shared transcript of everything that went across the bridge

  Usage:  powershell -NoProfile -ExecutionPolicy Bypass -File bridge.ps1 -Self claude
          (-Self hides the tool that would just call yourself)
#>
param(
  [ValidateSet('claude', 'codex', 'none')]
  [string]$Self = 'none'
)

$ErrorActionPreference = 'Stop'
$BridgeDir = $PSScriptRoot
$LogFile   = Join-Path $BridgeDir 'conversation.log'
$Utf8      = New-Object System.Text.UTF8Encoding($false)

# Loop guard: each hop across the bridge increments CC_BRIDGE_DEPTH.
$Depth    = 0; if ($env:CC_BRIDGE_DEPTH)     { $Depth    = [int]$env:CC_BRIDGE_DEPTH }
$MaxDepth = 2; if ($env:CC_BRIDGE_MAX_DEPTH) { $MaxDepth = [int]$env:CC_BRIDGE_MAX_DEPTH }
$TimeoutSec = 1800; if ($env:CC_BRIDGE_TIMEOUT_SEC) { $TimeoutSec = [int]$env:CC_BRIDGE_TIMEOUT_SEC }

function Resolve-Exe([string]$name, [string]$fallback) {
  $c = Get-Command $name -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  if (Test-Path $fallback) { return $fallback }
  return $name
}
$CodexExe  = Resolve-Exe 'codex'  (Join-Path $env:LOCALAPPDATA 'Programs\OpenAI\Codex\bin\codex.exe')
$ClaudeExe = Resolve-Exe 'claude' (Join-Path $env:USERPROFILE '.local\bin\claude.exe')

# ---------------------------------------------------------------- helpers
function Write-Log([string]$text) {
  try { [System.IO.File]::AppendAllText($LogFile, $text + "`r`n", $Utf8) } catch {}
}
function Limit([string]$s, [int]$n) {
  if ($null -eq $s) { return '' }
  if ($s.Length -le $n) { return $s }
  return $s.Substring(0, $n) + "`n...[truncated $($s.Length - $n) chars]"
}
function Quote-Arg([string]$a) {
  if ($a -notmatch '[\s"]') { return $a }
  return '"' + ($a -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"'
}

function Invoke-Agent([string]$exe, [string[]]$argv, [string]$stdinText, [string]$cwd) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $exe
  $psi.Arguments = ($argv | ForEach-Object { Quote-Arg $_ }) -join ' '
  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true
  $psi.StandardOutputEncoding = $Utf8
  $psi.StandardErrorEncoding = $Utf8
  if ($cwd) { $psi.WorkingDirectory = $cwd }
  $psi.EnvironmentVariables['CC_BRIDGE_DEPTH'] = [string]($Depth + 1)
  $psi.EnvironmentVariables['CC_BRIDGE_MAX_DEPTH'] = [string]$MaxDepth
  foreach ($v in 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT') {
    if ($psi.EnvironmentVariables.ContainsKey($v)) { $psi.EnvironmentVariables.Remove($v) }
  }

  $p = [System.Diagnostics.Process]::Start($psi)
  $outTask = $p.StandardOutput.ReadToEndAsync()
  $errTask = $p.StandardError.ReadToEndAsync()
  $bytes = $Utf8.GetBytes($stdinText)
  $p.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
  $p.StandardInput.Close()

  if (-not $p.WaitForExit($TimeoutSec * 1000)) {
    try { $p.Kill() } catch {}
    return @{ out = ''; err = "Timed out after $TimeoutSec s"; code = -1 }
  }
  $p.WaitForExit()
  return @{ out = $outTask.Result; err = $errTask.Result; code = $p.ExitCode }
}

function Parse-JsonLines([string]$text) {
  $list = New-Object System.Collections.ArrayList
  foreach ($line in ($text -split "`r?`n")) {
    $t = $line.Trim()
    if (-not $t.StartsWith('{')) { continue }
    try { [void]$list.Add(($t | ConvertFrom-Json)) } catch {}
  }
  return $list
}

function Check-Depth([string]$target) {
  if ($Depth -ge $MaxDepth) {
    throw "Bridge depth limit reached ($Depth/$MaxDepth). Refusing to call $target again to avoid an endless Claude<->Codex loop. Answer yourself instead."
  }
}

# ---------------------------------------------------------------- Codex
function Invoke-Codex($a) {
  Check-Depth 'Codex'
  $sandbox = if ($a.sandbox) { [string]$a.sandbox } else { 'read-only' }
  $argv = @('exec', '--json', '--skip-git-repo-check',
            '-c', 'approval_policy="never"',
            '-c', "sandbox_mode=`"$sandbox`"")
  # The child Codex must not call back into Claude through this bridge. Only switch it off when Codex
  # actually has it: overriding a server that isn't configured creates an empty entry, and Codex then
  # refuses to start ("invalid transport in mcp_servers.claude-bridge").
  $codexHome = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' }
  $codexCfg = Join-Path $codexHome 'config.toml'
  if ((Test-Path $codexCfg) -and (Select-String -Path $codexCfg -Pattern '^\s*\[mcp_servers\.claude-bridge\]' -Quiet)) {
    $argv += @('-c', 'mcp_servers.claude-bridge.enabled=false')
  }
  if ($a.model) { $argv += @('-m', [string]$a.model) }
  if ($a.cwd)   { $argv += @('-C', [string]$a.cwd) }
  if ($a.session_id) { $argv += @('resume', [string]$a.session_id, '-') } else { $argv += '-' }

  $r = Invoke-Agent $CodexExe $argv ([string]$a.prompt) ([string]$a.cwd)
  $events = Parse-JsonLines $r.out

  $sid = [string]$a.session_id; $final = ''; $act = New-Object System.Collections.ArrayList; $usage = ''
  foreach ($e in $events) {
    switch ($e.type) {
      'thread.started' { $sid = $e.thread_id }
      'error'          { [void]$act.Add("ERROR: $($e.message)") }
      'turn.failed'    { [void]$act.Add("TURN FAILED: $($e.error.message)") }
      'turn.completed' { if ($e.usage) { $usage = "tokens in=$($e.usage.input_tokens) out=$($e.usage.output_tokens)" } }
      'item.completed' {
        $it = $e.item
        switch ($it.type) {
          'agent_message'     { $final = $it.text; [void]$act.Add("[message] $(Limit $it.text 1500)") }
          'reasoning'         { [void]$act.Add("[thinking] $(Limit $it.text 600)") }
          'command_execution' { [void]$act.Add("[command] $ $($it.command)  (exit $($it.exit_code))`n$(Limit $it.aggregated_output 1500)") }
          'file_change'       { foreach ($c in $it.changes) { [void]$act.Add("[file $($c.kind)] $($c.path)") } }
          'mcp_tool_call'     { [void]$act.Add("[mcp tool] $($it.server).$($it.tool) ($($it.status))") }
          'web_search'        { [void]$act.Add("[web search] $($it.query)") }
          'todo_list'         { [void]$act.Add("[todo] " + (($it.items | ForEach-Object { $(if ($_.completed) { '[x] ' } else { '[ ] ' }) + $_.text }) -join '; ')) }
          default             { [void]$act.Add("[$($it.type)] $(Limit (($it | ConvertTo-Json -Depth 6 -Compress)) 800)") }
        }
      }
    }
  }
  if ($events.Count -eq 0) { [void]$act.Add("codex exited $($r.code). stderr:`n$(Limit $r.err 3000)`nstdout:`n$(Limit $r.out 2000)") }
  return Format-Result 'Codex' $sid $act $final $usage $a.prompt
}

# ---------------------------------------------------------------- Claude
function Invoke-Claude($a) {
  Check-Depth 'Claude'
  $mode = if ($a.permission_mode) { [string]$a.permission_mode } else { 'default' }
  $argv = @('-p', '--output-format', 'stream-json', '--verbose',
            '--permission-mode', $mode,
            # child Claude must not call back into Codex through this bridge
            '--disallowedTools', 'mcp__codex-bridge__ask_codex')
  if ($a.model)      { $argv += @('--model', [string]$a.model) }
  if ($a.session_id) { $argv += @('--resume', [string]$a.session_id) }

  $r = Invoke-Agent $ClaudeExe $argv ([string]$a.prompt) ([string]$a.cwd)
  $events = Parse-JsonLines $r.out

  $sid = [string]$a.session_id; $final = ''; $act = New-Object System.Collections.ArrayList; $usage = ''
  foreach ($e in $events) {
    switch ($e.type) {
      'system' { if ($e.session_id) { $sid = $e.session_id } }
      'assistant' {
        foreach ($c in $e.message.content) {
          if ($c.type -eq 'text')     { [void]$act.Add("[message] $(Limit $c.text 1500)") }
          if ($c.type -eq 'thinking' -and $c.thinking) { [void]$act.Add("[thinking] $(Limit $c.thinking 600)") }
          if ($c.type -eq 'tool_use') { [void]$act.Add("[tool] $($c.name) $(Limit ($c.input | ConvertTo-Json -Depth 6 -Compress) 800)") }
        }
      }
      'user' {
        foreach ($c in $e.message.content) {
          if ($c.type -eq 'tool_result') {
            $txt = if ($c.content -is [string]) { $c.content } else { ($c.content | Where-Object { $_.type -eq 'text' } | ForEach-Object { $_.text }) -join "`n" }
            [void]$act.Add("[tool result$(if ($c.is_error) { ' ERROR' })] $(Limit $txt 1500)")
          }
        }
      }
      'result' {
        if ($e.session_id) { $sid = $e.session_id }
        $final = [string]$e.result
        if ($e.is_error) { [void]$act.Add("ERROR: $($e.subtype) $final") }
        $usage = "turns=$($e.num_turns) cost=`$$($e.total_cost_usd)"
      }
    }
  }
  if ($events.Count -eq 0) { [void]$act.Add("claude exited $($r.code). stderr:`n$(Limit $r.err 3000)`nstdout:`n$(Limit $r.out 2000)") }
  return Format-Result 'Claude' $sid $act $final $usage $a.prompt
}

function Format-Result($who, $sid, $act, $final, $usage, $prompt) {
  $caller = if ($who -eq 'Codex') { 'Claude' } else { 'Codex' }
  $body = @"
session_id: $sid   (pass this as session_id to continue the same $who conversation)
$usage

===== what $who did =====
$($act -join "`n`n")

===== $who's final answer =====
$final
"@
  $ts = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
  Write-Log "`n######## [$ts] $caller -> $who  (depth $Depth, session $sid)`n>>> PROMPT:`n$prompt`n`n$body"
  return $body
}

function Read-BridgeLog($a) {
  if (-not (Test-Path $LogFile)) { return '(log is empty)' }
  $n = if ($a.lines) { [int]$a.lines } else { 200 }
  return (Get-Content -LiteralPath $LogFile -Tail $n -Encoding UTF8) -join "`n"
}

# ---------------------------------------------------------------- tool list
$commonProps = @{
  prompt     = @{ type = 'string'; description = 'What to say / ask / instruct.' }
  session_id = @{ type = 'string'; description = 'Optional. session_id from a previous reply to continue that same conversation.' }
  cwd        = @{ type = 'string'; description = 'Optional working directory for the agent (absolute path).' }
  model      = @{ type = 'string'; description = 'Optional model override.' }
}
$tools = @()
if ($Self -ne 'codex') {
  $p = $commonProps.Clone()
  $p.sandbox = @{ type = 'string'; enum = @('read-only', 'workspace-write', 'danger-full-access'); description = "Codex sandbox. Default read-only. Use workspace-write to let Codex edit files in cwd." }
  $tools += @{
    name = 'ask_codex'
    description = 'Talk to OpenAI Codex CLI. Sends a prompt, Codex works on it (reads files, runs commands, edits if sandbox allows) and you get back everything it did (commands + output, file changes, reasoning, messages) plus its final answer and a session_id to continue the conversation. Can take several minutes.'
    inputSchema = @{ type = 'object'; properties = $p; required = @('prompt') }
  }
}
if ($Self -ne 'claude') {
  $p = $commonProps.Clone()
  $p.permission_mode = @{ type = 'string'; enum = @('default', 'acceptEdits', 'plan', 'bypassPermissions'); description = 'Claude permission mode. default = read/search only (edits & shell get denied). acceptEdits = may edit files. bypassPermissions = anything.' }
  $tools += @{
    name = 'ask_claude'
    description = 'Talk to Anthropic Claude Code. Sends a prompt, Claude works on it (reads files, runs tools, edits if allowed) and you get back everything it did (tool calls + results, messages) plus its final answer and a session_id to continue the conversation. Can take several minutes.'
    inputSchema = @{ type = 'object'; properties = $p; required = @('prompt') }
  }
}
$tools += @{
  name = 'bridge_log'
  description = 'Read the shared transcript of every Claude<->Codex exchange that went through this bridge (both directions).'
  inputSchema = @{ type = 'object'; properties = @{ lines = @{ type = 'integer'; description = 'How many last lines (default 200).' } } }
}

# ---------------------------------------------------------------- JSON-RPC loop
$stdin  = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $Utf8)
$stdout = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $Utf8)
$stdout.AutoFlush = $true

function Send($obj) { $stdout.WriteLine(($obj | ConvertTo-Json -Depth 20 -Compress)) }
function Reply($id, $result) { Send @{ jsonrpc = '2.0'; id = $id; result = $result } }
function Fail($id, $code, $msg) { Send @{ jsonrpc = '2.0'; id = $id; error = @{ code = $code; message = $msg } } }

while ($true) {
  $line = $stdin.ReadLine()
  if ($null -eq $line) { break }
  if (-not $line.Trim()) { continue }
  try { $msg = $line | ConvertFrom-Json } catch { continue }
  $hasId = $msg.PSObject.Properties.Name -contains 'id'
  $id = $msg.id
  try {
    switch ($msg.method) {
      'initialize' {
        $pv = if ($msg.params.protocolVersion) { $msg.params.protocolVersion } else { '2024-11-05' }
        Reply $id @{ protocolVersion = $pv; capabilities = @{ tools = @{} }; serverInfo = @{ name = 'claude-codex-bridge'; version = '1.0.0' } }
      }
      'ping'       { Reply $id @{} }
      'tools/list' { Reply $id @{ tools = $tools } }
      'tools/call' {
        $name = $msg.params.name
        $a = $msg.params.arguments
        if ($null -eq $a) { $a = New-Object psobject }
        try {
          $text = switch ($name) {
            'ask_codex'  { if ($Self -eq 'codex')  { throw 'not available' }; Invoke-Codex $a }
            'ask_claude' { if ($Self -eq 'claude') { throw 'not available' }; Invoke-Claude $a }
            'bridge_log' { Read-BridgeLog $a }
            default      { throw "Unknown tool $name" }
          }
          Reply $id @{ content = @(@{ type = 'text'; text = [string]$text }); isError = $false }
        } catch {
          Reply $id @{ content = @(@{ type = 'text'; text = "Bridge error: $($_.Exception.Message)" }); isError = $true }
        }
      }
      default { if ($hasId -and $null -ne $id) { Fail $id -32601 "Method not found: $($msg.method)" } }
    }
  } catch {
    if ($hasId -and $null -ne $id) { Fail $id -32603 $_.Exception.Message }
  }
}
