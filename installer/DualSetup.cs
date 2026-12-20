// Dual setup
// Installs Dual for the current user (no admin needed) and the Claude <-> Codex MCP bridge.
//   DualSetup.exe                 install / update
//   DualSetup.exe --uninstall     remove Dual (your sessions in %APPDATA%\Dual are kept)
// Options: --desktop (also a desktop icon), --no-bridge (skip the MCP bridge),
//          --remove-bridge (with --uninstall), --yes (no questions), --no-pause
//          --update --result <file>: unattended update started by Dual itself (no window, keeps the
//          old version if anything fails, writes the outcome as JSON to <file>, then reopens Dual)
// Written for the C# 5 compiler that ships with Windows (.NET Framework 4.x).

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32;

class DualSetup
{
    const string Version = "0.8.0";
    const string ClaudeServerName = "codex-bridge";   // bridge name inside Claude Code
    const string CodexServerName  = "claude-bridge";  // bridge name inside Codex
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Dual";
    const int MinNodeMajor = 20;

    static bool yes, updateMode, swapped;
    static string resultFile;

    static int Main(string[] args)
    {
        bool ownNode = false, uninstall = false, noPause = false, desktop = false, noBridge = false, removeBridge = false;
        for (int i = 0; i < args.Length; i++)
        {
            string a = args[i];
            string s = a.ToLowerInvariant().TrimStart('-', '/');
            if (s == "update") { updateMode = true; yes = true; noPause = true; noBridge = true; continue; }
            if (s == "result" && i + 1 < args.Length) { resultFile = args[++i]; continue; }
            if (s == "uninstall" || s == "u") uninstall = true;
            else if (s == "no-pause") noPause = true;
            else if (s == "desktop") desktop = true;
            else if (s == "no-bridge") noBridge = true;
            else if (s == "own-node") ownNode = true; // use a private Node.js copy even if one is installed
            else if (s == "remove-bridge") removeBridge = true;
            else if (s == "yes" || s == "y" || s == "quiet") { yes = true; noPause = true; }
        }

        // In --update mode there is no console window (output goes to a log file): console calls must not throw.
        try { Console.OutputEncoding = Encoding.UTF8; } catch { }
        AppDomain.CurrentDomain.UnhandledException += delegate(object sender, UnhandledExceptionEventArgs e)
        {
            if (!updateMode) return;
            bool restored = Rollback(); // last resort: never leave Dual closed and half-installed
            WriteResult(false, restored || !swappedEver ? "install" : "partial", Convert.ToString(e.ExceptionObject));
            RelaunchDual();
        };
        try { Console.Title = "Dual setup"; } catch { }
        Title("Dual " + Version + (uninstall ? "  -  uninstall" : "  -  setup"));
        int errors = 0;
        try
        {
            errors = uninstall ? Uninstall(removeBridge) : Install(desktop, noBridge, ownNode);
        }
        catch (Exception ex)
        {
            errors++;
            Fail("\n  Error: " + ex.Message);
            bool restored = Rollback();
            if (updateMode) { WriteResult(false, restored || !swappedEver ? "install" : "partial", ex.Message); RelaunchDual(); }
        }

        if (!noPause)
        {
            Console.WriteLine();
            Console.WriteLine("Press any key to close...");
            try { Console.ReadKey(true); } catch { }
        }
        return errors == 0 ? 0 : 1;
    }

    // ================================================================== paths
    static string LocalAppData() { return Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData); }
    static string RoamingAppData() { return Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData); }
    static string Home() { return Environment.GetFolderPath(Environment.SpecialFolder.UserProfile); }
    static string InstallDir() { return Path.Combine(LocalAppData(), @"Programs\Dual"); }
    static string AppDir() { return Path.Combine(InstallDir(), "app"); }
    static string StartMenuLink() { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Dual.lnk"); }
    static string DesktopLink() { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Dual.lnk"); }
    static string BridgeDir() { return Path.Combine(LocalAppData(), "claude-codex-bridge"); }

    // ================================================================== install
    static int Install(bool desktop, bool noBridge, bool ownNode)
    {
        int errors = 0;
        string dir = InstallDir();
        string claude = FindClaude(), codex = FindCodex();
        Info("Install folder : " + dir);
        Info("Claude Code    : " + (claude ?? "not found"));
        Info("Codex CLI      : " + (codex ?? "not found"));
        Console.WriteLine();

        // 0. a running Dual would keep using the old files
        StopRunningDual();

        // 1. app files
        Step("Installing Dual");
        Directory.CreateDirectory(dir);
        string app = AppDir();
        // Unpack next to the old version first, then swap folders, so a failure never leaves a half-installed app.
        string fresh = app + ".new", previous = app + ".old";
        if (Directory.Exists(fresh)) Directory.Delete(fresh, true);
        Directory.CreateDirectory(fresh);
        using (Stream res = Resource("dual-app.zip"))
        using (ZipArchive zip = new ZipArchive(res, ZipArchiveMode.Read))
        {
            foreach (ZipArchiveEntry e in zip.Entries)
            {
                string target = Path.GetFullPath(Path.Combine(fresh, e.FullName.Replace('/', '\\')));
                if (!target.StartsWith(fresh + "\\", StringComparison.OrdinalIgnoreCase)) continue; // never write outside
                if (e.FullName.EndsWith("/")) { Directory.CreateDirectory(target); continue; }
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                e.ExtractToFile(target, true);
            }
        }
        StopIconHelper(app);
        // an earlier update was interrupted between the two renames: the backup is the only working copy
        if (!Directory.Exists(app) && Directory.Exists(previous)) Retry(delegate { Directory.Move(previous, app); });
        if (Directory.Exists(previous)) try { Directory.Delete(previous, true); } catch { }
        bool hadOld = Directory.Exists(app);
        if (hadOld) Retry(delegate { Directory.Move(app, previous); });
        try { Retry(delegate { Directory.Move(fresh, app); }); }
        catch { if (hadOld) Retry(delegate { Directory.Move(previous, app); }); throw; }
        swapped = hadOld; // the backup stays until every remaining step has succeeded (see Rollback)
        // versioned file name: Windows caches shortcut icons by path, so a new name shows a changed icon right away
        foreach (string old in Directory.GetFiles(dir, "dual*.ico")) try { File.Delete(old); } catch { }
        string icon = Path.Combine(dir, "dual-" + Version + ".ico");
        File.Copy(Path.Combine(app, @"build\dual.ico"), icon, true);
        Ok("done");

        // 2. Node.js runtime
        Step("Looking for Node.js " + MinNodeMajor + "+");
        string node = ownNode ? null : FindNode();
        if (node != null) Ok(node);
        else
        {
            Console.WriteLine("not found");
            node = DownloadNode(Path.Combine(dir, "node"));
        }

        // 3. shortcuts + Apps & features entry
        bool wantDesktop = desktop || File.Exists(DesktopLink()) || (!updateMode && Ask("Also put a Dual icon on the desktop?", false));
        Step("Adding Dual to the Start menu");
        string conhost = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "conhost.exe");
        string arguments = "--headless \"" + node + "\" \"" + Path.Combine(app, @"electron\server.cjs") + "\"";
        MakeShortcut(StartMenuLink(), conhost, arguments, app, icon);
        if (wantDesktop) MakeShortcut(DesktopLink(), conhost, arguments, app, icon);
        RefreshShellIcons();
        Ok("done (type \"Dual\" in Windows search)");

        Step("Registering in Apps & features");
        string self = Path.Combine(dir, "DualSetup.exe");
        string me = Assembly.GetExecutingAssembly().Location;
        if (!string.Equals(Path.GetFullPath(me), Path.GetFullPath(self), StringComparison.OrdinalIgnoreCase)) File.Copy(me, self, true);
        using (RegistryKey k = Registry.CurrentUser.CreateSubKey(UninstallKey))
        {
            k.SetValue("DisplayName", "Dual");
            k.SetValue("DisplayVersion", Version);
            k.SetValue("Publisher", "Dual");
            k.SetValue("DisplayIcon", icon);
            k.SetValue("InstallLocation", dir);
            k.SetValue("UninstallString", "\"" + self + "\" --uninstall");
            k.SetValue("QuietUninstallString", "\"" + self + "\" --uninstall --yes");
            k.SetValue("NoModify", 1, RegistryValueKind.DWord);
            k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            k.SetValue("EstimatedSize", (int)(DirSize(dir) / 1024), RegistryValueKind.DWord);
        }
        Ok("done");

        // every required step worked: the backup of the previous version is no longer needed
        if (swapped) { try { Directory.Delete(previous, true); } catch { } swapped = false; }

        // 4. MCP bridge (lets Claude and Codex call each other from their own CLIs too)
        if (noBridge && updateMode)
        {
            // automatic update: leave the CLI configs alone, but bring an installed bridge script up to date
            string bs = Path.Combine(BridgeDir(), "bridge.ps1");
            if (File.Exists(bs)) try { using (Stream res = Resource("bridge.ps1")) using (FileStream f = File.Create(bs)) res.CopyTo(f); Ok("Bridge script updated"); } catch (Exception e) { Warn("Bridge script not updated: " + e.Message); }
        }
        else if (noBridge) Info("Skipping the Claude <-> Codex MCP bridge (--no-bridge).");
        else errors += InstallBridge(claude, codex);

        // 5. check what Dual needs at runtime
        Console.WriteLine();
        if (claude == null) Warn("Claude Code was not found. Install it and log in (claude), or Dual can only use Codex.");
        if (codex == null) Warn("Codex CLI was not found. Install it and log in (codex login), or Dual can only use Claude.");
        if (FindBrowser() == null) { errors++; Warn("Microsoft Edge or Google Chrome is needed to show the Dual window."); }

        Console.WriteLine();
        if (errors == 0) Ok("Dual is installed.");
        else Warn("Dual is installed, with " + errors + " problem(s) above.");
        if (updateMode) { WriteResult(true, null, null); RelaunchDual(); }
        else if (Ask("Open Dual now?", true)) Process.Start(new ProcessStartInfo(StartMenuLink()) { UseShellExecute = true });
        return errors;
    }

    static int Uninstall(bool removeBridge)
    {
        string dir = InstallDir();
        StopRunningDual();
        foreach (string l in new[] { StartMenuLink(), DesktopLink() })
            if (File.Exists(l)) { Step("Removing " + l); File.Delete(l); Ok("done"); }
        Step("Removing Apps & features entry");
        try { Registry.CurrentUser.DeleteSubKeyTree(UninstallKey); } catch { }
        Ok("done");

        if (removeBridge || Ask("Also remove the Claude <-> Codex MCP bridge from Claude Code and Codex?", false))
            UninstallBridge();

        if (Directory.Exists(dir))
        {
            Step("Deleting " + dir);
            string me = Path.GetFullPath(Assembly.GetExecutingAssembly().Location);
            if (me.StartsWith(dir + "\\", StringComparison.OrdinalIgnoreCase))
            {
                // this exe is inside the folder: delete everything we can now, the rest right after we exit
                foreach (string sub in Directory.GetDirectories(dir)) try { Directory.Delete(sub, true); } catch { }
                foreach (string f in Directory.GetFiles(dir)) if (!string.Equals(f, me, StringComparison.OrdinalIgnoreCase)) try { File.Delete(f); } catch { }
                ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 >nul & rmdir /s /q \"" + dir + "\"");
                psi.CreateNoWindow = true; psi.UseShellExecute = false;
                Process.Start(psi);
            }
            else Directory.Delete(dir, true);
            Ok("done");
        }
        Console.WriteLine();
        Ok("Dual was removed. Your sessions are still in " + Path.Combine(RoamingAppData(), "Dual") + " (delete that folder to remove them too).");
        return 0;
    }

    // ================================================================== update mode helpers
    delegate void Action0();
    static void Retry(Action0 a)
    {
        for (int i = 0; ; i++)
        {
            try { a(); return; }
            catch (IOException) { if (i >= 20) throw; }
            catch (UnauthorizedAccessException) { if (i >= 20) throw; }
            System.Threading.Thread.Sleep(500); // a file may still be in use for a moment
        }
    }

    /** The taskbar-icon helper runs from app\build; it exits with Dual, but make sure before swapping folders. */
    static bool swappedEver;
    /** Puts the previous version back if the new one was already swapped in. True when it was restored. */
    static bool Rollback()
    {
        if (!swapped) return false;
        swappedEver = true;
        string app = AppDir(), previous = app + ".old", failed = app + ".failed";
        try
        {
            if (Directory.Exists(failed)) Directory.Delete(failed, true);
            Retry(delegate { Directory.Move(app, failed); });
            Retry(delegate { Directory.Move(previous, app); });
            try { Directory.Delete(failed, true); } catch { }
            swapped = false;
            Warn("The previous version of Dual was restored.");
            return true;
        }
        catch (Exception e) { Fail("Could not restore the previous version: " + e.Message); return false; }
    }

    static void StopIconHelper(string app)
    {
        foreach (Process p in Process.GetProcessesByName("DualIcon"))
        {
            try
            {
                string f = p.MainModule.FileName;
                if (f.StartsWith(app + "\\", StringComparison.OrdinalIgnoreCase) && !p.WaitForExit(3000)) { p.Kill(); p.WaitForExit(3000); }
            }
            catch { }
        }
    }

    static string Json(string v) { return v == null ? "null" : "\"" + v.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", " ").Replace("\n", " ") + "\""; }
    static void WriteResult(bool ok, string category, string error)
    {
        if (resultFile == null) return;
        try
        {
            File.WriteAllText(resultFile, "{\"ok\":" + (ok ? "true" : "false") + ",\"version\":" + Json(Version) + ",\"category\":" + Json(category)
                + ",\"error\":" + Json(error) + ",\"at\":" + (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds + "}");
        }
        catch { }
    }
    static void RelaunchDual()
    {
        try { if (File.Exists(StartMenuLink())) Process.Start(new ProcessStartInfo(StartMenuLink()) { UseShellExecute = true }); } catch { }
    }

    // ================================================================== running instance
    static void StopRunningDual()
    {
        string f = Path.Combine(Path.Combine(RoamingAppData(), "Dual"), "instance.json");
        if (!File.Exists(f)) return;
        Match m = Regex.Match(File.ReadAllText(f), "\"pid\"\\s*:\\s*(\\d+)");
        if (!m.Success) return;
        Process p;
        try { p = Process.GetProcessById(int.Parse(m.Groups[1].Value)); } catch { return; } // not running
        if (!string.Equals(p.ProcessName, "node", StringComparison.OrdinalIgnoreCase)) return; // pid reused by something else
        if (updateMode)
        {
            // Dual started this installer and is quitting by itself; never kill its process tree (that includes us)
            Step("Waiting for Dual to close");
            if (!p.WaitForExit(20000)) { try { p.Kill(); p.WaitForExit(5000); } catch { } }
            Ok("done");
            return;
        }
        Warn("Dual is running. It has to close first (a running agent turn will be stopped).");
        if (!Ask("Close Dual now?", true)) throw new Exception("Close Dual, then run setup again.");
        Step("Closing Dual");
        // only this one process and the agent processes it started
        Process k = Process.Start(new ProcessStartInfo("taskkill", "/PID " + p.Id + " /T /F") { CreateNoWindow = true, UseShellExecute = false });
        k.WaitForExit(15000);
        try { p.WaitForExit(5000); } catch { }
        Ok("done");
    }

    // ================================================================== Node.js
    static string FindNode()
    {
        List<string> candidates = new List<string>();
        string onPath = FindOnPath("node", new[] { ".exe" });
        if (onPath != null) candidates.Add(onPath);
        candidates.Add(Path.Combine(LocalAppData(), @"Programs\nodejs\node.exe"));
        candidates.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"nodejs\node.exe"));
        candidates.Insert(0, Path.Combine(InstallDir(), @"node\node.exe")); // a private copy from an earlier setup wins
        foreach (string c in candidates)
        {
            if (!File.Exists(c)) continue;
            RunResult r = Run(c, "-v");
            Match m = Regex.Match(r.Output, @"v(\d+)\.");
            if (r.Code == 0 && m.Success && int.Parse(m.Groups[1].Value) >= MinNodeMajor) return c;
        }
        return null;
    }

    static string DownloadNode(string targetDir)
    {
        ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
        using (WebClient wc = new WebClient())
        {
            wc.Headers[HttpRequestHeader.UserAgent] = "DualSetup";
            Step("Finding the current Node.js LTS");
            string index = wc.DownloadString("https://nodejs.org/dist/index.json");
            string version = null;
            foreach (Match m in Regex.Matches(index, "\\{[^{}]*\\}"))
            {
                string o = m.Value;
                if (Regex.IsMatch(o, "\"lts\"\\s*:\\s*\"") && o.Contains("\"win-x64-zip\""))
                { version = Regex.Match(o, "\"version\"\\s*:\\s*\"(v[0-9.]+)\"").Groups[1].Value; break; }
            }
            if (string.IsNullOrEmpty(version)) throw new Exception("Could not find a Node.js release. Install Node.js 20+ from https://nodejs.org and run setup again.");
            Ok(version);

            string name = "node-" + version + "-win-x64";
            string baseUrl = "https://nodejs.org/dist/" + version + "/";
            string zipPath = Path.Combine(Path.GetTempPath(), name + ".zip");
            Step("Downloading Node.js " + version + " (about 30 MB)");
            wc.DownloadFile(baseUrl + name + ".zip", zipPath);
            Ok("done");

            Step("Checking the download");
            string sums = wc.DownloadString(baseUrl + "SHASUMS256.txt");
            Match sm = Regex.Match(sums, "([0-9a-f]{64})\\s+" + Regex.Escape(name + ".zip"));
            string actual;
            using (FileStream fs = File.OpenRead(zipPath)) actual = BitConverter.ToString(SHA256.Create().ComputeHash(fs)).Replace("-", "").ToLowerInvariant();
            if (!sm.Success || sm.Groups[1].Value != actual) { File.Delete(zipPath); throw new Exception("The Node.js download did not match its official checksum, so it was not used."); }
            Ok("checksum OK");

            Step("Installing Node.js for Dual");
            Directory.CreateDirectory(targetDir);
            string exe = Path.Combine(targetDir, "node.exe");
            using (ZipArchive zip = ZipFile.OpenRead(zipPath))
            {
                foreach (ZipArchiveEntry e in zip.Entries)
                {
                    if (e.FullName == name + "/node.exe") e.ExtractToFile(exe, true);
                    else if (e.FullName == name + "/LICENSE") e.ExtractToFile(Path.Combine(targetDir, "LICENSE"), true);
                }
            }
            File.Delete(zipPath);
            if (!File.Exists(exe)) throw new Exception("node.exe was not in the download.");
            Ok(exe);
            return exe;
        }
    }

    // ================================================================== MCP bridge
    static int InstallBridge(string claude, string codex)
    {
        int errors = 0;
        Console.WriteLine();
        Info("Claude <-> Codex MCP bridge (lets each CLI ask the other: ask_codex / ask_claude)");
        string dir = BridgeDir();
        string script = Path.Combine(dir, "bridge.ps1");
        Step("Installing bridge script");
        Directory.CreateDirectory(dir);
        using (Stream res = Resource("bridge.ps1"))
        using (FileStream fs = File.Create(script)) res.CopyTo(fs);
        Ok("done");

        if (claude == null) Warn("Claude Code not found: skipped. Run setup again after installing it.");
        else
        {
            Step("Adding '" + ClaudeServerName + "' to Claude Code (your other MCP servers are kept)");
            Run(claude, "mcp remove " + ClaudeServerName + " -s user");
            RunResult r = Run(claude, "mcp add " + ClaudeServerName + " --scope user -- powershell -NoProfile -ExecutionPolicy Bypass -File \"" + script + "\" -Self claude");
            if (r.Code == 0) Ok("done"); else { errors++; Fail("failed: " + r.Output.Trim()); }
        }

        Step("Adding '" + CodexServerName + "' to Codex (your other MCP servers are kept)");
        string cfg = CodexConfigPath();
        Directory.CreateDirectory(Path.GetDirectoryName(cfg));
        string toml = File.Exists(cfg) ? File.ReadAllText(cfg) : "";
        if (toml.Length > 0) File.Copy(cfg, cfg + ".bak", true);
        string body = "command = \"powershell\"\r\n"
              + "args = [\"-NoProfile\", \"-ExecutionPolicy\", \"Bypass\", \"-File\", '" + script + "', \"-Self\", \"codex\"]\r\n"
              + "env_vars = [\"CC_BRIDGE_DEPTH\", \"CC_BRIDGE_MAX_DEPTH\"]\r\n"
              + "startup_timeout_sec = 30\r\n"
              + "tool_timeout_sec = 1800\r\n";
        toml = SetTomlTable(toml, "[mcp_servers." + CodexServerName + "]", body);
        File.WriteAllText(cfg, toml, new UTF8Encoding(false));
        Ok(codex == null ? "done (it will work once Codex is installed)" : "done");

        Step("Testing the bridge");
        string test = TestBridge(script);
        if (test == null) Ok("works"); else { errors++; Fail(test); }
        return errors;
    }

    static void UninstallBridge()
    {
        string claude = FindClaude();
        if (claude != null) { Step("Removing the bridge from Claude Code"); Run(claude, "mcp remove " + ClaudeServerName + " -s user"); Ok("done"); }
        string cfg = CodexConfigPath();
        if (File.Exists(cfg))
        {
            Step("Removing the bridge from Codex");
            File.Copy(cfg, cfg + ".bak", true);
            File.WriteAllText(cfg, RemoveTomlBlock(File.ReadAllText(cfg), CodexServerName), new UTF8Encoding(false));
            Ok("done");
        }
        string script = Path.Combine(BridgeDir(), "bridge.ps1");
        if (File.Exists(script)) File.Delete(script);
    }

    static string TestBridge(string script)
    {
        ProcessStartInfo psi = new ProcessStartInfo("powershell", "-NoProfile -ExecutionPolicy Bypass -File \"" + script + "\" -Self none");
        psi.UseShellExecute = false; psi.CreateNoWindow = true;
        psi.RedirectStandardInput = true; psi.RedirectStandardOutput = true; psi.RedirectStandardError = true;
        using (Process p = Process.Start(psi))
        {
            var o = p.StandardOutput.ReadToEndAsync();
            var e = p.StandardError.ReadToEndAsync();
            p.StandardInput.WriteLine("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":{\"protocolVersion\":\"2025-06-18\",\"capabilities\":{},\"clientInfo\":{\"name\":\"setup\",\"version\":\"1\"}}}");
            p.StandardInput.WriteLine("{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/list\"}");
            p.StandardInput.Close();
            if (!p.WaitForExit(60000)) { try { p.Kill(); } catch { } return "the bridge did not answer within 60s"; }
            if (o.Result.Contains("ask_codex") && o.Result.Contains("ask_claude")) return null;
            return "unexpected answer: " + o.Result + e.Result;
        }
    }

    static string CodexConfigPath()
    {
        string ch = Environment.GetEnvironmentVariable("CODEX_HOME");
        if (string.IsNullOrEmpty(ch)) ch = Path.Combine(Home(), ".codex");
        return Path.Combine(ch, "config.toml");
    }

    // Sets the body of one table, in place if it exists (its sub-tables such as per-tool approvals are kept), else appends it.
    static string SetTomlTable(string toml, string header, string body)
    {
        List<string> outLines = new List<string>();
        bool skipping = false, found = false;
        foreach (string raw in toml.Replace("\r\n", "\n").Split('\n'))
        {
            string t = raw.Trim();
            if (t.StartsWith("["))
            {
                skipping = false;
                if (t == header && !found) { found = true; skipping = true; outLines.Add(header); outLines.Add(body.TrimEnd()); outLines.Add(""); continue; }
            }
            if (!skipping) outLines.Add(raw);
        }
        string result = string.Join("\r\n", outLines.ToArray());
        if (!found)
        {
            result = result.TrimEnd();
            if (result.Length > 0) result += "\r\n\r\n";
            result += header + "\r\n" + body;
        }
        return result;
    }

    // Removes [mcp_servers.<name>] and its [mcp_servers.<name>.*] sub-tables; everything else is kept.
    static string RemoveTomlBlock(string toml, string name)
    {
        string header = "[mcp_servers." + name + "]", subPrefix = "[mcp_servers." + name + ".";
        List<string> outLines = new List<string>();
        bool skipping = false;
        foreach (string raw in toml.Replace("\r\n", "\n").Split('\n'))
        {
            string t = raw.Trim();
            if (t.StartsWith("[")) skipping = (t == header || t.StartsWith(subPrefix));
            if (!skipping) outLines.Add(raw);
        }
        return string.Join("\r\n", outLines.ToArray());
    }

    // ================================================================== lookups
    static string FindClaude()
    {
        string p = FindOnPath("claude", new[] { ".exe", ".cmd" });
        foreach (string f in new[] { Path.Combine(Home(), @".local\bin\claude.exe"), Path.Combine(RoamingAppData(), @"npm\claude.cmd") })
            if (p == null && File.Exists(f)) p = f;
        return p;
    }
    static string FindCodex()
    {
        string p = FindOnPath("codex", new[] { ".exe", ".cmd" });
        foreach (string f in new[] { Path.Combine(LocalAppData(), @"Programs\OpenAI\Codex\bin\codex.exe"), Path.Combine(RoamingAppData(), @"npm\codex.cmd") })
            if (p == null && File.Exists(f)) p = f;
        return p;
    }
    static string FindBrowser()
    {
        string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
        foreach (string f in new[] {
            Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"), Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"), Path.Combine(pf86, @"Google\Chrome\Application\chrome.exe"),
            Path.Combine(LocalAppData(), @"Google\Chrome\Application\chrome.exe") })
            if (File.Exists(f)) return f;
        return null;
    }
    static string FindOnPath(string name, string[] exts)
    {
        // user PATH from the registry too: a fresh install may not be in this process's PATH yet
        string path = (Environment.GetEnvironmentVariable("PATH") ?? "") + ";" + (Environment.GetEnvironmentVariable("PATH", EnvironmentVariableTarget.User) ?? "");
        foreach (string d in path.Split(';'))
        {
            string dir = Environment.ExpandEnvironmentVariables(d.Trim());
            if (dir.Length == 0) continue;
            foreach (string ext in exts)
                try { string p = Path.Combine(dir, name + ext); if (File.Exists(p)) return p; } catch { }
        }
        return null;
    }

    // ================================================================== system helpers
    static Stream Resource(string name)
    {
        Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        if (s == null) throw new Exception("setup is damaged: missing " + name);
        return s;
    }

    static void MakeShortcut(string path, string target, string arguments, string workDir, string icon)
    {
        Type t = Type.GetTypeFromProgID("WScript.Shell");
        object shell = Activator.CreateInstance(t);
        object lnk = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { path });
        Type lt = lnk.GetType();
        lt.InvokeMember("TargetPath", BindingFlags.SetProperty, null, lnk, new object[] { target });
        lt.InvokeMember("Arguments", BindingFlags.SetProperty, null, lnk, new object[] { arguments });
        lt.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, lnk, new object[] { workDir });
        lt.InvokeMember("IconLocation", BindingFlags.SetProperty, null, lnk, new object[] { icon + ",0" });
        lt.InvokeMember("Description", BindingFlags.SetProperty, null, lnk, new object[] { "Watch Claude and Codex work together" });
        lt.InvokeMember("WindowStyle", BindingFlags.SetProperty, null, lnk, new object[] { 7 });
        lt.InvokeMember("Save", BindingFlags.InvokeMethod, null, lnk, null);
    }

    static void RefreshShellIcons()
    {
        try
        {
            string ie4 = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "ie4uinit.exe");
            if (File.Exists(ie4)) Process.Start(new ProcessStartInfo(ie4, "-show") { CreateNoWindow = true, UseShellExecute = false }).WaitForExit(10000);
        }
        catch { }
    }

    static long DirSize(string dir)
    {
        long n = 0;
        foreach (string f in Directory.GetFiles(dir, "*", SearchOption.AllDirectories)) try { n += new FileInfo(f).Length; } catch { }
        return n;
    }

    class RunResult { public int Code; public string Output; }
    static RunResult Run(string exe, string arguments)
    {
        ProcessStartInfo psi = new ProcessStartInfo();
        bool isScript = exe.EndsWith(".cmd", StringComparison.OrdinalIgnoreCase);
        psi.FileName = isScript ? "cmd.exe" : exe;
        psi.Arguments = isScript ? "/c \"\"" + exe + "\" " + arguments + "\"" : arguments;
        psi.UseShellExecute = false; psi.CreateNoWindow = true;
        psi.RedirectStandardOutput = true; psi.RedirectStandardError = true; psi.RedirectStandardInput = true;
        psi.StandardOutputEncoding = Encoding.UTF8; psi.StandardErrorEncoding = Encoding.UTF8;
        using (Process p = Process.Start(psi))
        {
            p.StandardInput.Close();
            var o = p.StandardOutput.ReadToEndAsync();
            var e = p.StandardError.ReadToEndAsync();
            if (!p.WaitForExit(120000)) { try { p.Kill(); } catch { } }
            RunResult r = new RunResult();
            r.Code = p.HasExited ? p.ExitCode : -1;
            r.Output = o.Result + e.Result;
            return r;
        }
    }

    static bool Ask(string q, bool def)
    {
        if (yes) return def;
        Console.Write("  ? " + q + (def ? " [Y/n] " : " [y/N] "));
        string a;
        try { a = (Console.ReadLine() ?? "").Trim().ToLowerInvariant(); } catch { return def; }
        if (a.Length == 0) return def;
        return a.StartsWith("y") || a.StartsWith("j"); // j = ja
    }

    static void Title(string s) { Color(ConsoleColor.White, "\n  " + s + "\n\n"); }
    static void Step(string s)  { Console.Write("  > " + s + " ... "); }
    static void Info(string s)  { Console.WriteLine("  " + s); }
    static void Ok(string s)    { Color(ConsoleColor.Green, s + "\n"); }
    static void Warn(string s)  { Color(ConsoleColor.Yellow, "  ! " + s + "\n"); }
    static void Fail(string s)  { Color(ConsoleColor.Red, s + "\n"); }
    static void Color(ConsoleColor c, string s)
    {
        ConsoleColor old = ConsoleColor.Gray;
        try { old = Console.ForegroundColor; Console.ForegroundColor = c; } catch { }
        Console.Write(s);
        try { Console.ForegroundColor = old; } catch { }
    }
}
