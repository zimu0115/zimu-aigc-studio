// 静默找图：用系统自带的网页组件去 Pinterest 找图，不用另装浏览器。协议和 native/Pins.swift 一样：从标准输入读一段 JSON，结果写到标准输出。
// 找图时看不见、不占任务栏、不碰鼠标；只有登录、自己逛的时候才开窗口。登录只存在这台电脑上，密码由用户自己在 Pinterest 页面里填，这里不读。
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

sealed class Quiet : Form {      // 放在屏幕外面，不抢焦点
    public Quiet() { FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; Bounds = new Rectangle(-20000, -20000, 1280, 1600); }
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x08000000 | 0x80; return p; } }
}
static class Pins {
    const string HOME = "https://www.pinterest.com/";
    static readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue }; static Dictionary<string, object> ask; static string op = ""; static CoreWebView2Environment room; static Form main; static readonly List<Form> pops = new List<Form>();
    const string READ = @"(()=>{const rows=[...document.querySelectorAll('a[href*=""/pin/""] img[src*=""i.pinimg.com""]')].map(im=>{const card=im.closest('[data-test-id=""pin""]')||im.closest('a');return{page:im.closest('a').href.split('?')[0],image:im.src,title:im.alt||'',ad:/Promoted|Sponsored|推广|广告/.test(card.innerText||'')}});window.scrollBy(0,innerHeight*1.2);return{rows,none:/couldn't find any Pins|没有找到/.test(document.body?document.body.innerText:'')}})()";
    static void Done(object value) { var b = new UTF8Encoding(false).GetBytes(json.Serialize(value)); using (var o = Console.OpenStandardOutput()) { o.Write(b, 0, b.Length); o.Flush(); } Environment.Exit(0); }
    static bool Ours(string host) { return Regex.IsMatch(host, @"(^|\.)pinterest\.[a-z]{2,3}(\.[a-z]{2})?$"); }
    static bool Allowed(string s) { Uri u; return Uri.TryCreate(s, UriKind.Absolute, out u) && (u.Scheme == "about" || u.Scheme == "https" && (op == "login" || Ours(u.Host))); }
    static void Open(string s) { if (s.StartsWith("https:")) try { Process.Start(new ProcessStartInfo(s) { UseShellExecute = true }); } catch { } }
    static string Search(string w) { return HOME + "search/pins/?q=" + Uri.EscapeDataString(w); }
    static string[] List(string k) { object v; return ask.TryGetValue(k, out v) && v is System.Collections.IEnumerable && !(v is string) ? ((System.Collections.IEnumerable)v).Cast<object>().Select(x => "" + x).ToArray() : new string[0]; }
    static async Task<WebView2> View(Control on) { var v = new WebView2 { Dock = DockStyle.Fill }; on.Controls.Add(v); await v.EnsureCoreWebView2Async(room); var s = v.CoreWebView2.Settings; s.AreDevToolsEnabled = false; s.IsStatusBarEnabled = false; s.IsPasswordAutosaveEnabled = false; return v; }
    static async Task<bool> Signed(WebView2 v) { return (await v.CoreWebView2.CookieManager.GetCookiesAsync(HOME)).Any(c => c.Name == "_auth" && c.Value == "1"); }

    [STAThread] static void Main() {
        try { using (var i = Console.OpenStandardInput()) using (var r = new StreamReader(i, new UTF8Encoding(false))) ask = json.Deserialize<Dictionary<string, object>>(r.ReadToEnd()); } catch { } ask = ask ?? new Dictionary<string, object>(); op = ask.ContainsKey("op") ? "" + ask["op"] : "";
        if (!new[] { "search", "login", "look", "state", "forget" }.Contains(op)) Done(new { error = "没有这个操作" });
        if (ask.ContainsKey("parent")) try { var p = Process.GetProcessById(Convert.ToInt32(ask["parent"])); p.EnableRaisingEvents = true; p.Exited += (s, e) => Environment.Exit(0); if (p.HasExited) return; } catch { }      // 工作台退出了，这里也跟着退
        Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false); bool show = op == "login" || op == "look"; main = show ? new Form() : new Quiet();
        if (show) Frame(main, op == "login" ? "登录 Pinterest" : "Pinterest", op == "login" ? new Size(520, 760) : new Size(1080, 780), true);
        main.Shown += async (s, e) => { try { await Run(); } catch (Exception x) { Done(new { error = x is WebView2RuntimeNotFoundException ? "这台电脑还没有微软的网页组件（WebView2）" : x.Message }); } }; Application.Run(main);
    }
    static void Frame(Form f, string title, Size size, bool first) { float k = f.DeviceDpi / 96f; f.Text = title; f.StartPosition = FormStartPosition.CenterScreen; f.ClientSize = new Size((int)Math.Min(size.Width * k, Screen.PrimaryScreen.WorkingArea.Width - 40), (int)Math.Min(size.Height * k, Screen.PrimaryScreen.WorkingArea.Height - 60)); try { f.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { } if (first) f.Shown += (s, e) => { f.TopMost = true; f.Activate(); f.TopMost = false; }; }
    static async Task Run() {
        var dir = Environment.GetEnvironmentVariable("ZIMU_PINS_HOME") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ZimuPins");
        room = await CoreWebView2Environment.CreateAsync(null, dir, new CoreWebView2EnvironmentOptions("--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --disable-features=CalculateNativeWinOcclusion", "zh-CN"));
        if (op == "search") { await Find(); return; }
        var v = await View(main);
        if (op == "state") Done(new { login = await Signed(v) });
        if (op == "forget") { await v.CoreWebView2.Profile.ClearBrowsingDataAsync(); Done(new { login = await Signed(v) }); }
        var title = main.Text; Guard(v, main, title); main.FormClosing += async (s, e) => { e.Cancel = true; main.Hide(); Done(new { login = await Signed(v) }); };
        v.CoreWebView2.NavigationCompleted += (s, e) => { if (!e.IsSuccess && v.CoreWebView2.Source.StartsWith(HOME) && (e.WebErrorStatus == CoreWebView2WebErrorStatus.HostNameNotResolved || e.WebErrorStatus == CoreWebView2WebErrorStatus.CannotConnect || e.WebErrorStatus == CoreWebView2WebErrorStatus.Timeout || e.WebErrorStatus == CoreWebView2WebErrorStatus.Disconnected)) Done(new { login = false, error = "" + e.WebErrorStatus }); };
        v.CoreWebView2.Navigate(op == "login" ? HOME + "login/" : Search(ask.ContainsKey("word") ? "" + ask["word"] : ""));
        while (op == "login") { if (await Signed(v)) { await Task.Delay(1500); Done(new { login = true }); } await Task.Delay(700); }
    }
    static void Guard(WebView2 v, Form f, string title) {      // 标题栏写明现在是哪个网站
        var c = v.CoreWebView2; c.SourceChanged += (s, e) => { Uri u; f.Text = title + (Uri.TryCreate(c.Source, UriKind.Absolute, out u) && u.Host != "" ? " · " + u.Host : ""); };
        c.NavigationStarting += (s, e) => { if (Allowed(e.Uri)) return; e.Cancel = true; if (e.IsUserInitiated) Open(e.Uri); };
        c.WindowCloseRequested += (s, e) => { if (f != main) f.Close(); };
        c.NewWindowRequested += async (s, e) => {
            if (!Allowed(e.Uri)) { e.Handled = true; Open(e.Uri); return; }
            var d = e.GetDeferral(); try { var p = new Form(); Frame(p, "登录", new Size(500, 680), true); pops.Add(p); p.FormClosed += (x, y) => pops.Remove(p); p.Show(main); var n = await View(p); Guard(n, p, "登录"); e.NewWindow = n.CoreWebView2; e.Handled = true; } finally { d.Complete(); } };
    }
    static async Task Find() {
        var words = List("words"); var seen = new HashSet<string>(List("seen")); int each = ask.ContainsKey("each") ? Convert.ToInt32(ask["each"]) : 20; var begin = Stopwatch.StartNew(); var views = new List<WebView2>(); var failed = new string[words.Length];
        var got = words.Select(w => new List<object>()).ToArray(); var keys = words.Select(w => new HashSet<string>()).ToArray(); var idle = new int[words.Length]; var over = new bool[words.Length];
        if (words.Length == 0) Done(new { rows = got, login = false, error = "" });
        for (int i = 0; i < words.Length; i++) {
            var v = await View(main); if (i == 0 && !await Signed(v)) Done(new { rows = new object[0], login = true, error = "" }); int n = i; v.CoreWebView2.IsMuted = true;
            v.CoreWebView2.NavigationStarting += (s, e) => { if (!Allowed(e.Uri)) e.Cancel = true; }; v.CoreWebView2.NewWindowRequested += (s, e) => e.Handled = true;
            v.CoreWebView2.NavigationCompleted += (s, e) => { if (!e.IsSuccess && e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled && e.HttpStatusCode == 0) failed[n] = "" + e.WebErrorStatus; }; v.CoreWebView2.Navigate(Search(words[i])); views.Add(v);
        }
        while (over.Contains(false) && begin.Elapsed.TotalSeconds < 60) {
            await Task.Delay(700);
            for (int i = 0; i < words.Length; i++) {
                if (over[i]) continue; if (failed[i] != null) { over[i] = true; continue; }
                Dictionary<string, object> r; try { r = json.Deserialize<Dictionary<string, object>>(await views[i].CoreWebView2.ExecuteScriptAsync(READ)); } catch { continue; } if (r == null || !r.ContainsKey("rows")) continue; int before = got[i].Count;
                foreach (Dictionary<string, object> row in ((System.Collections.IEnumerable)r["rows"]).Cast<Dictionary<string, object>>()) {
                    Uri page, image; if ((bool)row["ad"] || !Uri.TryCreate("" + row["page"], UriKind.Absolute, out page) || !Uri.TryCreate("" + row["image"], UriKind.Absolute, out image) || !Ours(page.Host) || !Regex.IsMatch(page.AbsolutePath, @"^/pin/\d+/?$")) continue;
                    var key = string.Join("/", image.AbsolutePath.Split('/').Skip(2)); if (seen.Contains(key) || !keys[i].Add(key)) continue; got[i].Add(new { page = "" + row["page"], image = "" + row["image"], title = ("" + row["title"]).Replace("其中包括图片：", ""), key, word = i });
                }
                idle[i] = got[i].Count == before ? idle[i] + 1 : 0; over[i] = got[i].Count >= each || (got[i].Count == 0 ? idle[i] >= (r["none"] is bool && (bool)r["none"] ? 5 : 30) : idle[i] >= 7);
            }
        }
        bool empty = got.All(g => g.Count == 0); Done(new { rows = got.Select(g => g.Take(each).ToArray()).ToArray(), login = empty && !await Signed(views[0]), error = failed.FirstOrDefault(x => x != null) ?? "", seconds = begin.Elapsed.TotalSeconds });
    }
}
