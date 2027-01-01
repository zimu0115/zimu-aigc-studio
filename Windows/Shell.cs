// Windows 外壳：一个窗口，里面放工作台的网页；负责启停本机后台、选文件、下载、快捷键、深浅色。
// 四个软件共用这一份，叫什么、有几步写在打包时生成的 Kind 里（见 build.py）。
// 只用系统自带的 .NET Framework 4.8 和网页组件 WebView2，不用另装东西。做的事和 Mac 的 App.swift、main.swift 一样。
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

static class App {
    public static readonly string Home = AppDomain.CurrentDomain.BaseDirectory, Program = Path.Combine(Home, "app");
    public static readonly string Brand = Kind.Brand, Id = Kind.Id;
    public static readonly string Data = Environment.GetEnvironmentVariable("ZIMU_HOME") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Brand);
    public static string Version { get { try { return File.ReadAllText(Path.Combine(Program, "版本.txt")).Trim(); } catch { return ""; } } }
    [STAThread] static void Main() {
        Native.SetCurrentProcessExplicitAppUserModelID(Id);
        var tag = Environment.GetEnvironmentVariable("ZIMU_HOME") == null ? "" : "." + (uint)Data.GetHashCode();      // 试用数据另算一份，不和正式的抢
        bool first; using (var one = new Mutex(true, @"Local\" + Id + tag, out first)) using (var knock = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\" + Id + tag + ".show")) {
            if (!first) { Native.AllowSetForegroundWindow(-1); knock.Set(); return; }      // 已经开着：把那个窗口叫到前面
            Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
            Directory.CreateDirectory(Data);
            Application.ThreadException += (s, e) => Shell.Log("外壳出错 " + e.Exception);
            Application.Run(new Shell(knock));
        }
    }
}

static class Native {
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern int SetCurrentProcessExplicitAppUserModelID(string id);
    [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int pid);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetSystemMenu(IntPtr h, bool revert);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool InsertMenu(IntPtr m, int at, int flags, IntPtr id, string text);
    [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr h, int what, ref int value, int size);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)] public static extern void SHCreateItemFromParsingName(string path, IntPtr ctx, ref Guid id, out IShellItem item);
}

[ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IShellItem { void BindToHandler(); void GetParent(); void GetDisplayName(uint kind, [MarshalAs(UnmanagedType.LPWStr)] out string name); void GetAttributes(); void Compare(); }
[ComImport, Guid("42F85136-DB7E-439C-85F1-E4075D135FC8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IFileDialog {
    [PreserveSig] int Show(IntPtr owner); void SetFileTypes(); void SetFileTypeIndex(); void GetFileTypeIndex(); void Advise(); void Unadvise();
    void SetOptions(uint o); void GetOptions(out uint o); void SetDefaultFolder(IShellItem i); void SetFolder(IShellItem i); void GetFolder(); void GetCurrentSelection(); void SetFileName(); void GetFileName();
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string t); void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string t); void SetFileNameLabel(); void GetResult(out IShellItem i);
}

/// 黑底或白底的圆角按钮，和页面里的一样。
sealed class Pill : Button {
    public bool Main = true; public Color Ink = Color.Black, On = Color.White, Soft = Color.Gainsboro;
    public Pill() { SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true); FlatStyle = FlatStyle.Flat; }
    protected override void OnPaint(PaintEventArgs e) {
        var g = e.Graphics; g.Clear(Parent.BackColor); g.SmoothingMode = SmoothingMode.AntiAlias; var r = new RectangleF(.5f, .5f, Width - 1, Height - 1); float d = r.Height;
        using (var p = new GraphicsPath()) { p.AddArc(r.X, r.Y, d, d, 90, 180); p.AddArc(r.Right - d, r.Y, d, d, 270, 180); p.CloseFigure(); using (var b = new SolidBrush(Main ? Ink : Soft)) g.FillPath(b, p); }
        TextRenderer.DrawText(g, Text, Font, ClientRectangle, Main ? On : Ink, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
    }
}

/// 打开时和出错时的那一页。
sealed class Cover : Panel {
    public readonly Pill Again = new Pill { Text = "重新打开", Visible = false }; public readonly Pill Get = new Pill { Text = "下载网页组件", Visible = false, Main = false };
    readonly Image logo; readonly System.Windows.Forms.Timer tick = new System.Windows.Forms.Timer { Interval = 33 }; float turn; string text = ""; bool busy = true;
    public Cover(string picture) {
        DoubleBuffered = true; ResizeRedraw = true; Dock = DockStyle.Fill; try { logo = Image.FromFile(picture); } catch { }
        Controls.Add(Again); Controls.Add(Get); tick.Tick += (s, e) => { turn = (turn + 14) % 360; Invalidate(); }; tick.Start(); VisibleChanged += (s, e) => tick.Enabled = Visible && busy;
    }
    public void Say(string t, bool wait, bool get = false) { text = t; busy = wait; tick.Enabled = wait; Again.Visible = !wait; Get.Visible = get; OnResize(EventArgs.Empty); Invalidate(); }
    float K { get { return DeviceDpi / 96f; } }
    protected override void OnResize(EventArgs e) {
        base.OnResize(e); int w = (int)(132 * K), h = (int)(38 * K), y = Height / 2 + (int)(76 * K), gap = (int)(10 * K);
        Again.Font = Get.Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold); Again.SetBounds(Get.Visible ? Width / 2 - w - gap / 2 : (Width - w) / 2, y, w, h); Get.SetBounds(Width / 2 + gap / 2, y, w, h);
    }
    protected override void OnPaint(PaintEventArgs e) {
        var g = e.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias; g.InterpolationMode = InterpolationMode.HighQualityBicubic; float s = 72 * K, mid = Height / 2f - 20 * K; var dark = BackColor.GetBrightness() < .5;
        if (logo != null) g.DrawImage(logo, (Width - s) / 2, mid - 92 * K, s, s);
        using (var f = new Font("Microsoft YaHei UI", 16, FontStyle.Bold)) TextRenderer.DrawText(g, App.Brand, f, new Rectangle(0, (int)(mid - 8 * K), Width, (int)(36 * K)), dark ? Color.White : Color.FromArgb(29, 29, 31), TextFormatFlags.HorizontalCenter);
        if (busy) using (var p = new Pen(dark ? Color.FromArgb(200, 255, 255, 255) : Color.FromArgb(190, 30, 30, 32), 2 * K)) g.DrawArc(p, Width / 2f - 9 * K, mid + 44 * K, 18 * K, 18 * K, turn, 270);
        else using (var f = new Font("Microsoft YaHei UI", 9.5f)) TextRenderer.DrawText(g, text, f, new Rectangle((int)(Width / 2 - 240 * K), (int)(mid + 38 * K), (int)(480 * K), (int)(52 * K)), dark ? Color.FromArgb(165, 165, 171) : Color.FromArgb(110, 110, 115), TextFormatFlags.HorizontalCenter | TextFormatFlags.WordBreak);
    }
}

sealed class Shell : Form {
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue }; readonly Cover cover; readonly Dictionary<string, string> kept = new Dictionary<string, string>();
    WebView2 web; Process back; string url = "", theme = "auto"; bool ready, leaving, sure, picking, full; int saving; FormWindowState before; double zoom = 1;
    static string Ini { get { return Path.Combine(App.Data, "窗口.txt"); } }
    public static void Log(string line) { try { var f = Path.Combine(App.Data, "日志.txt"); lock (typeof(Shell)) File.AppendAllText(f, DateTime.Now.ToString("MM-dd HH:mm:ss ") + line + "\r\n"); } catch { } }

    public Shell(EventWaitHandle knock) {
        try { foreach (var l in File.ReadAllLines(Ini)) { var at = l.IndexOf('='); if (at > 0) kept[l.Substring(0, at)] = l.Substring(at + 1); } } catch { }
        try { var f = new FileInfo(Path.Combine(App.Data, "日志.txt")); if (f.Length > 1 << 20) f.Delete(); } catch { }
        AutoScaleMode = AutoScaleMode.Dpi; Text = App.Brand; try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        KeyPreview = true; StartPosition = FormStartPosition.Manual; float k = DeviceDpi / 96f; var room = Screen.PrimaryScreen.WorkingArea;
        MinimumSize = new Size(Math.Min((int)(876 * k), room.Width), Math.Min((int)(640 * k), room.Height));
        var size = new Size((int)Math.Min(1480 * k, room.Width * .92), (int)Math.Min(940 * k, room.Height * .9)); Bounds = new Rectangle(room.X + (room.Width - size.Width) / 2, room.Y + (room.Height - size.Height) / 2, size.Width, size.Height);
        try { var v = Kept("place", "").Split(',').Select(int.Parse).ToArray(); var r = new Rectangle(v[0], v[1], v[2], v[3]); if (Screen.AllScreens.Any(x => { var i = Rectangle.Intersect(x.WorkingArea, r); return i.Width > 200 && i.Height > 120; })) Bounds = r; if (v[4] == 1) WindowState = FormWindowState.Maximized; } catch { }
        double z; if (double.TryParse(Kept("zoom", "1"), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out z)) zoom = Math.Max(.5, Math.Min(2, z));
        cover = new Cover(Path.Combine(App.Home, "logo.png")); Controls.Add(cover); cover.Again.Click += (s, e) => Connect(); cover.Get.Click += (s, e) => Open("https://go.microsoft.com/fwlink/p/?LinkId=2124703");
        theme = Kept("theme", "auto"); Wear(); SystemEvents.UserPreferenceChanged += Changed;
        var t = new Thread(() => { while (knock.WaitOne()) try { BeginInvoke((Action)Front); } catch { return; } }) { IsBackground = true }; t.Start();
        Activated += (s, e) => Native.AllowSetForegroundWindow(-1);      // 后台要打开文件夹时，让它能出现在最前面
        Shown += async (s, e) => { Refresh(); await Task.Delay(60); Connect(); };      // 先把开场画出来再去忙，不然会白一下
    }
    string Kept(string k, string other) { string v; return kept.TryGetValue(k, out v) ? v : other; }
    void Keep(string k, string v) { kept[k] = v; try { File.WriteAllLines(Ini, kept.Select(x => x.Key + "=" + x.Value)); } catch { } }
    static void Open(string what) { try { Process.Start(new ProcessStartInfo(what) { UseShellExecute = true }); } catch (Exception e) { Log("没打开 " + what + " " + e.Message); } }

    // ---- 样子 ----
    static bool SystemDark { get { try { return (Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1) as int? ?? 1) == 0; } catch { return false; } } }
    void Changed(object s, UserPreferenceChangedEventArgs e) { if (e.Category == UserPreferenceCategory.General) try { BeginInvoke((Action)Wear); } catch { } }
    void Wear() {
        bool dark = theme == "dark" || theme == "auto" && SystemDark; var page = dark ? Color.FromArgb(17, 17, 20) : Color.FromArgb(245, 245, 247); BackColor = cover.BackColor = page;
        foreach (var b in new[] { cover.Again, cover.Get }) { b.Ink = dark ? Color.FromArgb(245, 245, 247) : Color.FromArgb(17, 17, 19); b.On = dark ? Color.FromArgb(17, 17, 19) : Color.White; b.Soft = dark ? Color.FromArgb(42, 42, 47) : Color.FromArgb(228, 228, 232); }
        if (IsHandleCreated) { int on = dark ? 1 : 0, bar = dark ? 0x201C1C : 0xFFFFFF; if (Native.DwmSetWindowAttribute(Handle, 20, ref on, 4) != 0) Native.DwmSetWindowAttribute(Handle, 19, ref on, 4); Native.DwmSetWindowAttribute(Handle, 35, ref bar, 4); }      // Win11 标题栏和页面顶栏同色；Win10 没有这一项，只分深浅
        if (web != null && web.CoreWebView2 != null) { web.DefaultBackgroundColor = page; web.CoreWebView2.Profile.PreferredColorScheme = theme == "dark" ? CoreWebView2PreferredColorScheme.Dark : theme == "light" ? CoreWebView2PreferredColorScheme.Light : CoreWebView2PreferredColorScheme.Auto; }
        cover.Invalidate(true);
    }
    // 点标题栏左上角的图标，或在标题栏上点右键
    static readonly string[] Menu_ = { "全局设置…\tCtrl+,", "打开下载文件夹\tCtrl+J", "打开项目文件夹", "", "放大\tCtrl++", "缩小\tCtrl+-", "实际大小\tCtrl+0", "全屏\tF11", "", "刷新界面…\tCtrl+R", "重新连接后台…", "在浏览器中打开", "打开日志", "", "关于" + App.Brand };
    protected override void OnHandleCreated(EventArgs e) {
        base.OnHandleCreated(e); var m = Native.GetSystemMenu(Handle, false); for (int i = 0; i < Menu_.Length; i++) Native.InsertMenu(m, i, 0x400 | (Menu_[i] == "" ? 0x800 : 0), (IntPtr)(0x100 + i * 16), Menu_[i]); Native.InsertMenu(m, Menu_.Length, 0xC00, IntPtr.Zero, null);
        if (cover != null) Wear();
    }
    protected override void WndProc(ref Message m) { if (m.Msg == 0x112) { int n = (int)m.WParam.ToInt64() & 0xFFF0; if (n >= 0x100 && n < 0x100 + Menu_.Length * 16) { Do((n - 0x100) / 16); return; } } base.WndProc(ref m); }
    void Do(int n) {
        switch (n) {
            case 0: Page("zimuShell.settings()"); break; case 1: Open(Downloads); break; case 2: Page("openFolder().catch(fail)"); break;
            case 4: Zoom(zoom + .1); break; case 5: Zoom(zoom - .1); break; case 6: Zoom(1); break; case 7: Full(!full); break;
            case 9: if (!ready) Connect(); else if (Ask("刷新工作台界面？", "内容会先保存。正在出的图继续做，做好自动收回。", "刷新")) Later(async () => { await Flush(); web.Reload(); }); break;
            case 10: if (!ready) Connect(); else if (Ask("重新连接并打开工作台？", "内容会先保存，再重启本机后台。正在出的图继续做，做好自动收回。", "重新连接")) Later(async () => { await Flush(); Connect(); }); break;
            case 11: if (url != "") Open(url); break; case 12: Open(Path.Combine(App.Data, "日志.txt")); break;
            case 14: Ask(App.Brand + " " + App.Version, Kind.Say + "\n项目和素材都保存在这台电脑上。", "好", null); break;
        }
    }
    protected override bool ProcessCmdKey(ref Message m, Keys k) { return Key(k) || base.ProcessCmdKey(ref m, k); }
    bool Key(Keys k) {
        Keys c = k & Keys.KeyCode; bool ctrl = (k & Keys.Control) != 0, plain = (k & (Keys.Shift | Keys.Alt)) == 0;
        int what = k == Keys.F11 ? 7 : k == Keys.F5 || ctrl && plain && c == Keys.R ? 9 : !ctrl ? -1 : c == Keys.Oemplus || c == Keys.Add ? 4 : !plain ? -1 : c == Keys.OemMinus || c == Keys.Subtract ? 5 : c == Keys.D0 || c == Keys.NumPad0 ? 6 : c == Keys.Oemcomma ? 0 : c == Keys.J ? 1 : -1;
        if (what >= 0) { BeginInvoke((Action)(() => Do(what))); return true; }
        if (ctrl && plain && c >= Keys.D1 && c < Keys.D1 + Kind.Stages) { Page("window.zimuShell&&zimuShell.go(" + (c - Keys.D1) + ")"); return true; }
        return false;
    }
    void Zoom(double z) { zoom = Math.Round(Math.Max(.5, Math.Min(2, z)), 2); if (web != null) web.ZoomFactor = zoom; Keep("zoom", zoom.ToString(System.Globalization.CultureInfo.InvariantCulture)); }
    void Full(bool on) { if (on == full) return; if (on) { before = WindowState; WindowState = FormWindowState.Normal; FormBorderStyle = FormBorderStyle.None; WindowState = FormWindowState.Maximized; } else { FormBorderStyle = FormBorderStyle.Sizable; WindowState = before; } full = on; }
    void Front() { if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal; Show(); Activate(); Native.SetForegroundWindow(Handle); }

    /// 问一句。no 为 null 时只有一个按钮。
    bool Ask(string title, string text, string yes, string no = "取消") {
        float k = DeviceDpi / 96f; Func<int, int> x = n => (int)(n * k); bool dark = BackColor.GetBrightness() < .5; var ink = dark ? Color.White : Color.FromArgb(29, 29, 31);
        using (var f = new Form { Text = App.Brand, FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false, ShowInTaskbar = false, StartPosition = FormStartPosition.CenterParent, BackColor = dark ? Color.FromArgb(28, 28, 32) : Color.White, ClientSize = new Size(x(420), x(190)) }) {
            f.Controls.Add(new Label { Text = title, ForeColor = ink, Font = new Font("Microsoft YaHei UI", 12.5f, FontStyle.Bold), Bounds = new Rectangle(x(24), x(22), x(372), x(30)) });
            f.Controls.Add(new Label { Text = text, ForeColor = dark ? Color.FromArgb(165, 165, 171) : Color.FromArgb(110, 110, 115), Font = new Font("Microsoft YaHei UI", 9.5f), Bounds = new Rectangle(x(24), x(58), x(372), x(66)) });
            int right = x(396); foreach (var b in new[] { new { t = yes, main = true, r = DialogResult.OK }, new { t = no, main = false, r = DialogResult.Cancel } }) {
                if (b.t == null) continue; var font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold); int w = Math.Max(x(84), TextRenderer.MeasureText(b.t, font).Width + x(28)); right -= w;
                var p = new Pill { Text = b.t, Main = b.main, DialogResult = b.r, Font = font, Bounds = new Rectangle(right, x(134), w, x(36)), Ink = dark ? Color.FromArgb(245, 245, 247) : Color.FromArgb(17, 17, 19), On = dark ? Color.FromArgb(17, 17, 19) : Color.White, Soft = dark ? Color.FromArgb(42, 42, 47) : Color.FromArgb(236, 236, 240) }; f.Controls.Add(p); right -= x(10); if (b.main) f.AcceptButton = p; else f.CancelButton = p;
            }
            f.HandleCreated += (s, e) => { int on = dark ? 1 : 0; Native.DwmSetWindowAttribute(f.Handle, 20, ref on, 4); }; return f.ShowDialog(this) == DialogResult.OK;
        }
    }

    // ---- 后台 ----
    async void Connect() {
        ready = false; cover.Visible = true; cover.BringToFront(); cover.Say("", true); var old = back; back = null;
        if (old != null) await Task.Run(() => Stop(old));
        try { if (web == null) await Make(); } catch (WebView2RuntimeNotFoundException) { Fail("这台电脑还没有微软的网页组件（WebView2）。\n点「下载网页组件」装好，再点「重新打开」。", true); return; } catch (Exception e) { Log("网页组件 " + e); Drop(); Fail("窗口没有准备好：" + e.Message); return; }
        var p = new Process { EnableRaisingEvents = true, StartInfo = new ProcessStartInfo(Path.Combine(App.Program, @"runtime\python.exe"), "\"" + Path.Combine(App.Program, "server.py") + "\" --hold --parent " + Process.GetCurrentProcess().Id) {
            WorkingDirectory = App.Program, UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 } };
        var env = p.StartInfo.EnvironmentVariables; foreach (var k in new[] { "PYTHONHOME", "PYTHONPATH", "PYTHONSTARTUP", "PSModulePath" }) env.Remove(k); env["PYTHONUTF8"] = "1"; env["PYTHONDONTWRITEBYTECODE"] = "1"; env["PYTHONNOUSERSITE"] = "1";      // 用户自己装过的 Python 不能影响这一份
        bool again = false; p.ErrorDataReceived += (s, e) => { if (e.Data != null) Log(e.Data); };
        p.OutputDataReceived += (s, e) => { if (string.IsNullOrEmpty(e.Data) || e.Data[0] != '{') return; try { var d = json.Deserialize<Dictionary<string, object>>(e.Data); if (!d.ContainsKey("url")) return; again = d.ContainsKey("reused"); var to = d["url"] as string ?? ""; BeginInvoke((Action)(() => { if (back != p) return; if (!Ours(to)) { Fail("本机后台没有准备好，请点「重新打开」。"); return; } url = to; web.CoreWebView2.Navigate(to); })); } catch (Exception x) { Log("" + x); } };
        p.Exited += (s, e) => { try { BeginInvoke((Action)(() => { if (back != p) return; back = null; if (!leaving && !again) Fail("本机后台停了。已提交的出图不受影响，点「重新打开」继续。"); })); } catch { } };
        back = p; try { p.Start(); p.BeginOutputReadLine(); p.BeginErrorReadLine(); } catch (Exception e) { back = null; Log("" + e); Fail("无法启动本机后台：" + e.Message); }
    }
    static void Stop(Process p) { try { p.StandardInput.Close(); if (!p.WaitForExit(8000)) p.Kill(); } catch { } }      // 关掉它的输入，它就自己收尾退出
    void Fail(string why, bool get = false) { ready = false; cover.Visible = true; cover.BringToFront(); cover.Say(why, false, get); }

    // ---- 网页 ----
    static bool Ours(string s) { Uri u; return Uri.TryCreate(s, UriKind.Absolute, out u) && u.Scheme == "http" && u.Host == "127.0.0.1" && u.UserInfo == ""; }
    bool Mine(string s) { return Ours(s) && url != "" && new Uri(s).Port == new Uri(url).Port; }
    static bool Local(string s) { return Ours(s) || s.StartsWith("about:") || s.StartsWith("blob:") && Ours(s.Substring(5)); }
    void Drop() { if (web == null) return; var w = web; web = null; Controls.Remove(w); try { w.Dispose(); } catch { } }
    async Task Make() {
        var port = Environment.GetEnvironmentVariable("ZIMU_DEBUG_PORT"); var o = new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --disable-features=CalculateNativeWinOcclusion" + (port == null ? "" : " --remote-debugging-port=" + port), "zh-CN") { ScrollBarStyle = CoreWebView2ScrollbarStyle.FluentOverlay };
        var w = web = new WebView2 { Dock = DockStyle.Fill }; Controls.Add(w); cover.BringToFront(); await w.EnsureCoreWebView2Async(await CoreWebView2Environment.CreateAsync(null, Path.Combine(App.Data, "网页缓存"), o));
        var c = w.CoreWebView2; var s = c.Settings; s.AreBrowserAcceleratorKeysEnabled = false; s.AreDefaultScriptDialogsEnabled = false; s.IsStatusBarEnabled = false; s.IsZoomControlEnabled = false; s.IsPinchZoomEnabled = false; s.IsSwipeNavigationEnabled = false; s.AreDevToolsEnabled = port != null; s.IsPasswordAutosaveEnabled = false; s.IsGeneralAutofillEnabled = false;
        await c.AddScriptToExecuteOnDocumentCreatedAsync(Bridge); w.ZoomFactor = zoom; Wear();
        w.KeyDown += (a, e) => { if (Key(e.KeyCode | ModifierKeys)) e.Handled = true; };
        c.WebMessageReceived += Heard;
        c.FrameCreated += (a, e) => { var f = e.Frame; f.WebMessageReceived += (b, m) => HeardVideo(f, m); };
        c.NavigationStarting += (a, e) => { if (Mine(e.Uri) || e.Uri == "about:blank") return; e.Cancel = true; if (e.IsUserInitiated && e.Uri.StartsWith("http") && !Ours(e.Uri)) Open(e.Uri); };
        c.FrameNavigationStarting += (a, e) => { if (Local(e.Uri)) return; e.Cancel = true; if (e.IsUserInitiated && e.Uri.StartsWith("http")) Open(e.Uri); };
        c.NewWindowRequested += (a, e) => { e.Handled = true; if (e.IsUserInitiated && e.Uri.StartsWith("http") && !Ours(e.Uri)) Open(e.Uri); };
        c.NavigationCompleted += async (a, e) => { if (!Mine(c.Source)) return; if (e.IsSuccess) { ready = true;
            for (int i = 0; i < 25; i++) { string n = "1"; try { n = await w.ExecuteScriptAsync("performance.getEntriesByType('paint').length"); } catch { } if (n != "0") break; await Task.Delay(100); }      // 页面真的画出来了再撤掉开场，不闪白
            await Task.Delay(150); if (!ready || w != web) return; cover.Visible = false; w.Focus(); } else if (e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled) Fail("界面未能打开（" + e.WebErrorStatus + "）。请点「重新打开」。"); };
        c.ProcessFailed += (a, e) => { Log("网页进程 " + e.ProcessFailedKind + " " + e.Reason); if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited || e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) BeginInvoke((Action)(() => { Drop(); Fail("界面停了，内容都已保存。点「重新打开」恢复。"); })); };
        c.PermissionRequested += (a, e) => { e.Handled = true; e.SavesInProfile = false; e.State = Ours(e.Uri) && (e.PermissionKind == CoreWebView2PermissionKind.ClipboardRead || e.PermissionKind == CoreWebView2PermissionKind.MultipleAutomaticDownloads || e.PermissionKind == CoreWebView2PermissionKind.Autoplay) ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny; };
        c.ContextMenuRequested += (a, e) => {      // 右键只留剪切、复制、粘贴这些；浏览器自己的「返回、另存为」不要
            var keep = new[] { "cut", "copy", "paste", "pasteAndMatchStyle", "selectAll", "undo", "redo" }; for (int i = e.MenuItems.Count - 1; i >= 0; i--) if (!keep.Contains(e.MenuItems[i].Name)) e.MenuItems.RemoveAt(i); if (e.MenuItems.Count == 0 || !e.ContextMenuTarget.IsEditable && !e.ContextMenuTarget.HasSelection) e.Handled = true; };
        c.ScriptDialogOpening += (a, e) => { var d = e.GetDeferral(); BeginInvoke((Action)(() => { try { if (e.Kind == CoreWebView2ScriptDialogKind.Beforeunload) e.Accept(); else if (Ask(App.Brand, e.Message, e.Kind == CoreWebView2ScriptDialogKind.Alert ? "好" : "确定", e.Kind == CoreWebView2ScriptDialogKind.Alert ? null : "取消")) { if (e.Kind == CoreWebView2ScriptDialogKind.Prompt) e.ResultText = e.DefaultText; e.Accept(); } } finally { d.Complete(); } })); };
        c.DownloadStarting += (a, e) => {
            var name = Path.GetFileName(e.ResultFilePath); var to = Path.Combine(Downloads, name); for (int n = 2; File.Exists(to); n++) to = Path.Combine(Downloads, Path.GetFileNameWithoutExtension(name) + "-" + n + Path.GetExtension(name));
            e.ResultFilePath = to; e.Handled = true; saving++; var job = e.DownloadOperation; Toast("正在保存：" + Path.GetFileName(to));
            job.StateChanged += (x, y) => { if (job.State == CoreWebView2DownloadState.InProgress) return; saving--; Toast(job.State == CoreWebView2DownloadState.Completed ? "已保存到下载文件夹：" + Path.GetFileName(to) : "没有保存成功，请再试一次。"); }; };
    }
    // 页面原本是跟 Mac 外壳说话的，这里给它一个一样的说话口；只认 ⌘ 的快捷键，改认 Ctrl
    const string Bridge = @"(()=>{
 for(const T of [KeyboardEvent,MouseEvent])Object.defineProperty(T.prototype,'metaKey',{configurable:true,get(){return this.ctrlKey}})
 const wear=()=>document.documentElement?.classList.add('win','full');wear();document.addEventListener('DOMContentLoaded',wear)
 if(window!==top){try{if(top.webkit){window.webkit=top.webkit;return}}catch{}}
 const wait=new Map;let n=0,host=window.chrome?.webview;if(!host)return
 host.addEventListener('message',({data:d})=>{const w=d&&wait.get(d.zimu);if(!w)return;wait.delete(d.zimu);d.error?w[1](Error(d.error)):w[0](d.value)})
 const tell=(name,body,files)=>new Promise((yes,no)=>{wait.set(++n,[yes,no]);files?host.postMessageWithAdditionalObjects({id:n,name,body},files):host.postMessage({id:n,name,body})})
 // 视频页在另一个端口，够不着外壳页，自己直接跟外壳说。拖进来的文件夹只有外壳看得到它在哪，所以把刚松手的那几个一起递过去
 if(window!==top){let last=null;addEventListener('drop',e=>{last=[...(e.dataTransfer?.files||[])]},true);window.webkit={messageHandlers:{studio:{postMessage:body=>tell('studio',body,body.op==='droppedFolders'&&last?.length?last:null)}}};return}
 window.webkit={messageHandlers:{zimuFiles:{postMessage:body=>tell('zimuFiles',body)},zimuWindow:{postMessage:body=>host.postMessage({id:0,name:'zimuWindow',body})}}}
})()";
    void Page(string code) { if (ready && web != null) web.CoreWebView2.ExecuteScriptAsync(code); }
    void Toast(string t) { Page("window.zimuShell&&zimuShell.toast(" + json.Serialize(t) + ")"); }
    void Later(Func<Task> f) { BeginInvoke((Action)(async () => { try { await f(); } catch (Exception e) { Log("" + e); } })); }
    async Task Flush() {      // 先把正在改的存好；页面没反应也最多等三秒
        if (!ready || web == null) return; var done = new TaskCompletionSource<bool>(); int id = -1; EventHandler<CoreWebView2WebMessageReceivedEventArgs> hear = (s, e) => { if (e.WebMessageAsJson.Contains("\"flushed\"")) done.TrySetResult(true); }; var c = web.CoreWebView2; c.WebMessageReceived += hear;
        try { await c.ExecuteScriptAsync("Promise.resolve(window.zimuShell?.flush()).catch(()=>{}).then(()=>chrome.webview.postMessage({id:" + id + ",name:'flushed'}));0"); await Task.WhenAny(done.Task, Task.Delay(3000)); } finally { try { c.WebMessageReceived -= hear; } catch { } }
    }
    void Heard(object s, CoreWebView2WebMessageReceivedEventArgs e) {
        if (!Mine(e.Source)) return; Native.AllowSetForegroundWindow(-1);
        try {
            var m = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson); var body = m.ContainsKey("body") ? m["body"] as Dictionary<string, object> : null; if (body == null) return; int id = Convert.ToInt32(m["id"]); Func<string, bool> on = k => body.ContainsKey(k) && body[k] is bool && (bool)body[k];
            if ((string)m["name"] == "zimuFiles") { BeginInvoke((Action)(() => Reply(id, body, on))); return; }
            switch (body.ContainsKey("type") ? body["type"] as string : "") { case "theme": theme = on("auto") ? "auto" : on("dark") ? "dark" : "light"; Keep("theme", theme); Wear(); break; case "quit": sure = true; BeginInvoke((Action)Close); break; }
        } catch (Exception x) { Log("" + x); }
    }

    // ---- 视频页要的本机能力：选文件、选文件夹、拖进来的文件夹在哪、复制文字 ----
    static readonly string[] Docs = { "txt", "md", "markdown", "rtf", "doc", "docx", "pdf", "json", "srt", "csv", "fountain" }, Pictures = { "png", "jpg", "jpeg", "gif", "webp", "avif", "heic", "heif", "tiff", "tif", "bmp" }, Sounds = { "mp3", "wav" };
    void HeardVideo(CoreWebView2Frame f, CoreWebView2WebMessageReceivedEventArgs e) {
        if (!Ours(e.Source) || Mine(e.Source) || new Uri(e.Source).AbsolutePath != "/") return; Native.AllowSetForegroundWindow(-1);
        try {
            var m = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson); var body = m.ContainsKey("body") ? m["body"] as Dictionary<string, object> : null; if (body == null || m["name"] as string != "studio") return; int id = Convert.ToInt32(m["id"]);
            var dropped = (e.AdditionalObjects ?? new object[0]).OfType<CoreWebView2File>().Select(x => x.Path).ToArray(); BeginInvoke((Action)(() => ReplyVideo(f, id, body, dropped)));
        } catch (Exception x) { Log("" + x); }
    }
    void ReplyVideo(CoreWebView2Frame f, int id, Dictionary<string, object> body, string[] dropped) {
        object value = null; string bad = null, op = body.ContainsKey("op") ? body["op"] as string : "", group = body.ContainsKey("group") ? body["group"] as string ?? "" : "";
        Func<string[], object> rows = list => (list ?? new string[0]).Select(p => new { name = Path.GetFileName(p), path = p }).ToArray();
        try {
            if (op == "copy") { Clipboard.SetDataObject(body["text"] as string ?? "", true, 10, 80); value = true; }
            else if (op == "dragTypes") value = new string[0];      // Windows 拖动时网页自己就看得到类型
            else if (op == "droppedFolders") { if (dropped.Length == 0 || !dropped.All(Directory.Exists)) bad = "未能识别文件夹，请点「导入文件夹」选择。"; else value = rows(dropped); }
            else if (picking) bad = "请先关闭当前文件选择窗口。";
            else { picking = true; try {
                if (op == "place") value = (Folder("存到这里", null) ?? new string[1])[0];
                else if (op == "folder") value = rows(Folder("导入", null));
                else if (op == "scripts") value = rows(Files("选择剧本", "剧本文稿", Docs, true));
                else if (op == "images") { object only; bool sound = group == "audio", photo = group != "" || body.TryGetValue("imagesOnly", out only) && only is bool && (bool)only; value = rows(Files(sound ? "导入音色" : "导入参考资产", sound ? "声音" : photo ? "图片" : "图片和声音", sound ? Sounds : photo ? Pictures : Pictures.Concat(Sounds).ToArray(), true)); }
                else bad = "未识别的导入操作";
            } finally { picking = false; } }
        } catch (Exception e) { Log("" + e); bad = op == "copy" ? "剪贴板正被别的软件占用，请再试一次。" : "没有打开选择窗口，请再试一次。"; }
        try { f.PostWebMessageAsJson(json.Serialize(bad != null ? (object)new { zimu = id, error = bad } : new { zimu = id, value })); } catch (Exception e) { Log("视频页已经换掉 " + e.Message); }
    }
    string[] Files(string title, string what, string[] types, bool many) {
        using (var d = new OpenFileDialog { Multiselect = many, Title = title, CheckFileExists = true, RestoreDirectory = true, Filter = what + "|" + string.Join(";", types.Select(t => "*." + t)) }) return d.ShowDialog(this) == DialogResult.OK ? d.FileNames : null;
    }

    // ---- 文件 ----
    static string Downloads { get { try { var p = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders", "{374DE290-123F-4565-9164-39C4925E467B}", null) as string; if (!string.IsNullOrEmpty(p) && Directory.Exists(p = Environment.ExpandEnvironmentVariables(p))) return p; } catch { } return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads"); } }
    async void Reply(int id, Dictionary<string, object> body, Func<string, bool> on) {
        string[] got = null; string bad = null;
        if (picking) bad = "请先关闭当前文件选择窗口。"; else { picking = true; try { got = await Pick(body, on); } catch (Exception e) { Log("" + e); bad = "没有打开选择窗口，请再试一次。"; } picking = false; }
        if (web != null) web.CoreWebView2.PostWebMessageAsJson(json.Serialize(bad != null ? (object)new { zimu = id, error = bad } : new { zimu = id, value = new { paths = got ?? new string[0] } }));
    }
    async Task<string[]> Pick(Dictionary<string, object> body, Func<string, bool> on) {
        bool folders = on("folders"), many = !body.ContainsKey("multiple") || on("multiple"), place = on("place"); var types = (body.ContainsKey("types") ? body["types"] as System.Collections.IEnumerable : new object[0]).Cast<object>().Select(x => "" + x).ToArray();
        if (place || folders && !many) return Folder(place ? "放在这里" : "选择", place && body.ContainsKey("at") ? body["at"] as string : null);
        if (folders) {      // Windows 的选择窗口不能又选文件又选文件夹，先问一下要哪种
            var ask = new TaskCompletionSource<int>(); var m = new ContextMenuStrip { ShowImageMargin = false, Font = new Font("Microsoft YaHei UI", 10) }; m.Items.Add("选择图片…", null, (s, e) => ask.TrySetResult(1)); m.Items.Add("选择文件夹…", null, (s, e) => ask.TrySetResult(2)); m.Closed += (s, e) => BeginInvoke((Action)(() => ask.TrySetResult(0)));
            m.Show(Cursor.Position); Native.SetForegroundWindow(m.Handle); var n = await ask.Task; if (n == 0) return null; if (n == 2) return Folder("选择", null);
        }
        using (var d = new OpenFileDialog { Multiselect = many, Title = "选择文件", CheckFileExists = true, RestoreDirectory = true, Filter = types.Length == 0 ? "全部文件|*.*" : "可以用的文件|" + string.Join(";", types.Select(t => "*." + t)) }) return d.ShowDialog(this) == DialogResult.OK ? d.FileNames : null;
    }
    string[] Folder(string yes, string at) {
        var d = (IFileDialog)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7"))); uint o; d.GetOptions(out o); d.SetOptions(o | 0x20 | 0x40); d.SetTitle("选择文件夹"); d.SetOkButtonLabel(yes);
        if (!string.IsNullOrEmpty(at) && Directory.Exists(at)) { IShellItem i; var g = typeof(IShellItem).GUID; Native.SHCreateItemFromParsingName(at, IntPtr.Zero, ref g, out i); d.SetFolder(i); }
        if (d.Show(Handle) != 0) return null; IShellItem r; d.GetResult(out r); string p; r.GetDisplayName(0x80058000, out p); return new[] { p };
    }

    // ---- 关闭 ----
    async Task<bool> Busy() { try { using (var h = new System.Net.Http.HttpClient(new System.Net.Http.HttpClientHandler { UseProxy = false }) { Timeout = TimeSpan.FromSeconds(3) }) return (await h.GetStringAsync(url + "/health?busy=1")).Contains("\"busy\": true"); } catch { return false; } }
    protected override void OnFormClosing(FormClosingEventArgs e) {
        base.OnFormClosing(e); if (leaving || e.CloseReason == CloseReason.WindowsShutDown) { Bye(); return; }
        e.Cancel = true; Later(async () => {
            if (leaving) return;
            if (!sure && saving > 0 && !Ask("还有文件正在下载", "退出会中断这些下载。", "退出", "继续等待")) return;
            if (!sure && ready && await Busy() && !Ask("还有任务在做", "现在退出，正在出的图会接着做完，但不会自动做下一步。\n想让它一直做，点「先不退出」，把窗口最小化就行。", "退出", "先不退出")) return;
            leaving = true; await Flush(); Close(); });
    }
    void Bye() { leaving = true; var r = WindowState == FormWindowState.Normal && !full ? Bounds : RestoreBounds; Keep("place", string.Join(",", r.X, r.Y, r.Width, r.Height, WindowState == FormWindowState.Maximized && !full ? 1 : 0)); SystemEvents.UserPreferenceChanged -= Changed; try { if (back != null) back.StandardInput.Close(); } catch { } }
}
