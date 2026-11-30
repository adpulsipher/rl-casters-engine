// RL Career Casters Settings (2.5): the settings window, as a small Windows program so it opens
// straight away. It shows itself first, then starts "RL Career Casters.exe --settings --headless"
// out of sight, which reads the packs and config, saves, combines and downloads: one JSON message
// a line each way (see app/settings.js). This window only shows things and asks; it never
// changes a file itself.
//
// Built by tools/build.py (mcs, .NET Framework 4: in every Windows 10 and 11).
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("RL Career Casters Settings")]
[assembly: System.Reflection.AssemblyProduct("RL Career Casters")]

namespace Casters {
  static class Program {
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread]
    static int Main(string[] args) {
      try { SetProcessDPIAware(); } catch { }
      // the engine: next to this program, or as given (when the engine started this one)
      string engine = null;
      for (int i = 0; i + 1 < args.Length; i++) if (args[i] == "--engine") engine = args[i + 1];
      if (engine == null) engine = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "RL Career Casters.exe");
      var link = new Engine();
      string err = link.Start(engine);   // starts now, and gets ready while the window is built
      Application.EnableVisualStyles();
      Application.SetCompatibleTextRenderingDefault(false);
      Application.Run(new SettingsForm(link, err));
      return 0;
    }
  }

  // the casters engine, out of sight: messages come in on its stdout, go out on its stdin
  class Engine {
    Process p;
    StreamWriter input;
    readonly object lk = new object();
    readonly List<Dictionary<string, object>> inbox = new List<Dictionary<string, object>>();
    readonly StringBuilder errors = new StringBuilder();
    public bool Ended;
    public int ExitCode;
    static readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };

    public string Start(string exe) {
      if (!File.Exists(exe)) return "Can't find the casters (" + exe + "). Keep this program in the same folder as RL Career Casters.exe.";
      try {
        var si = new ProcessStartInfo(exe, "--settings --headless") {
          UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetDirectoryName(exe),
          RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
          StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
        };
        p = new Process { StartInfo = si, EnableRaisingEvents = true };
        p.OutputDataReceived += (s, e) => {
          if (e.Data == null) return;
          string line = e.Data.Trim();
          if (!line.StartsWith("{")) return; // (what it prints for people, not for us)
          try { var m = json.Deserialize<Dictionary<string, object>>(line); lock (lk) inbox.Add(m); } catch { }
        };
        p.ErrorDataReceived += (s, e) => { if (e.Data != null) lock (lk) errors.AppendLine(e.Data); };
        p.Exited += (s, e) => { try { ExitCode = p.ExitCode; } catch { } Ended = true; };
        p.Start();
        input = new StreamWriter(p.StandardInput.BaseStream, new UTF8Encoding(false)) { AutoFlush = true, NewLine = "\n" };
        p.BeginOutputReadLine();
        p.BeginErrorReadLine();
        return null;
      } catch (Exception ex) { return "Couldn't start the casters: " + ex.Message; }
    }
    public List<Dictionary<string, object>> Take() {
      lock (lk) { var l = new List<Dictionary<string, object>>(inbox); inbox.Clear(); return l; }
    }
    public string Errors { get { lock (lk) return errors.ToString().Trim(); } }
    public void Send(Dictionary<string, object> m) {
      try { if (input != null && !Ended) input.WriteLine(json.Serialize(m)); } catch { }
    }
    public void Quit() {
      Send(new Dictionary<string, object> { { "cmd", "quit" } });
      try { if (input != null) input.Close(); } catch { }
    }
  }

  class Slider {
    public FlowLayoutPanel Panel; public TrackBar Bar;
    public Slider(Font f) {
      Panel = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = new Padding(0) };
      Bar = new TrackBar { Minimum = 0, Maximum = 100, TickFrequency = 10, SmallChange = 5, LargeChange = 10, Width = 300 };
      var lab = new Label { AutoSize = true, Margin = new Padding(6, 10, 3, 3), Text = "0" };
      Bar.ValueChanged += (s, e) => lab.Text = Bar.Value.ToString();
      Panel.Controls.Add(Bar); Panel.Controls.Add(lab);
    }
    public int Value { get { return Bar.Value; } set { Bar.Value = Math.Max(0, Math.Min(100, value)); } }
  }

  class SettingsForm : Form {
    readonly Engine engine;
    Dictionary<string, object> S;      // what the engine knows: config, packs, version, folders
    Dictionary<string, object> check;  // what GitHub said
    bool saved, busy, closing;
    readonly Font font = new Font("Segoe UI", 10f), small = new Font("Segoe UI", 9f), head = new Font("Segoe UI Semibold", 11f);
    readonly Color grey = Color.FromArgb(96, 96, 96);
    float scale = 1f;

    ComboBox cLang, cPbp, cAna, cLive, cChat, cCrowd, cReverb, cUnits, cDuo;
    Slider vol, crowdVol, reverbAmt;
    Label seatNote, status, lVer;
    LinkLabel lNew;
    CheckBox chHub, chCheck, chName;
    TextBox tName, tSaid;
    ListView lv, lu;
    Button bCombine, bCheck, bFolder, bDownload, bPage, bData, bSave, bCancel;
    ProgressBar pb;
    readonly Timer timer = new Timer { Interval = 40 };
    List<string> pbpValues = new List<string>(), anaValues = new List<string>();
    static readonly string[] chatValues = { "sparse", "quiet", "normal", "chatty" };
    static readonly string[] venueValues = { "lan", "always", "off" };
    static readonly string[] duoValues = { "both", "roles" };

    public SettingsForm(Engine engine, string startError) {
      this.engine = engine;
      using (var g = CreateGraphics()) scale = g.DpiX / 96f;
      SuspendLayout();
      AutoScaleDimensions = new SizeF(96f, 96f);
      AutoScaleMode = AutoScaleMode.Dpi;
      Font = font;
      Text = "RL Career Casters Settings";
      ClientSize = new Size(660, 720);
      FormBorderStyle = FormBorderStyle.FixedDialog;
      MaximizeBox = false;
      StartPosition = FormStartPosition.CenterScreen;
      try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
      Build();
      ResumeLayout(false);
      PerformLayout();
      SetBusy(true, startError ?? "Loading your voice packs and settings...");
      if (startError != null) { pb.Visible = false; bSave.Enabled = false; }
      timer.Tick += (s, e) => Pump();
      timer.Start();
      Shown += (s, e) => { Activate(); };
      FormClosing += (s, e) => { closing = true; timer.Stop(); engine.Quit(); };
    }

    // ------------------------------------------------------------------ look
    Label NewLabel(string text, Font f = null) {
      return new Label { Text = text, AutoSize = true, Font = f ?? font, Margin = new Padding(3, 9, 12, 3) };
    }
    ComboBox NewCombo(params string[] items) {
      var c = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 360, Margin = new Padding(3, 5, 3, 3) };
      c.Items.AddRange(items);
      return c;
    }
    Button NewButton(string text) {
      return new Button { Text = text, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Padding = new Padding(10, 2, 10, 2), Margin = new Padding(3, 3, 6, 3), UseVisualStyleBackColor = true };
    }
    TableLayoutPanel NewGrid() {
      var t = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, Padding = new Padding(12), AutoScroll = true };
      t.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
      t.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
      return t;
    }
    static void AddRow(TableLayoutPanel t, Label label, Control ctl) {
      int r = t.RowCount; t.RowCount = r + 1;
      t.RowStyles.Add(new RowStyle(SizeType.AutoSize));
      if (label != null) { t.Controls.Add(label, 0, r); t.Controls.Add(ctl, 1, r); }
      else { t.Controls.Add(ctl, 0, r); t.SetColumnSpan(ctl, 2); }
    }
    void AddRow(TableLayoutPanel t, string text, Control ctl) { AddRow(t, text == null ? null : NewLabel(text), ctl); }
    ListView NewList(string[] cols, int[] widths) {
      var l = new ListView { View = View.Details, FullRowSelect = true, HideSelection = false, MultiSelect = false, HeaderStyle = ColumnHeaderStyle.Nonclickable, Dock = DockStyle.Fill };
      for (int i = 0; i < cols.Length; i++) l.Columns.Add(cols[i], (int)(widths[i] * scale));
      return l;
    }

    void Build() {
      var root = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 2, Padding = new Padding(10, 10, 10, 6) };
      root.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));
      root.RowStyles.Add(new RowStyle(SizeType.AutoSize));
      Controls.Add(root);
      var tabs = new TabControl { Dock = DockStyle.Fill, Padding = new Point(12, 4) };
      root.Controls.Add(tabs, 0, 0);

      // ---- Casters
      var tabC = new TabPage("Casters") { UseVisualStyleBackColor = true };
      var gC = NewGrid(); tabC.Controls.Add(gC); tabs.TabPages.Add(tabC);
      cLang = NewCombo("English", "Français (French)");
      cPbp = NewCombo(); cAna = NewCombo();
      cDuo = NewCombo("Both call the game, taking turns", "One on play-by-play, one on analysis");
      cLive = NewCombo("Male play-by-play, female analyst", "Female play-by-play, male analyst");
      cChat = NewCombo("Big moments only", "Quiet", "Normal (broadcast pace)", "Chatty");
      string[] venue = { "At LAN events (Worlds, Majors)", "Every match", "Off" };
      cCrowd = NewCombo(venue); cReverb = NewCombo(venue);
      cUnits = NewCombo("km/h", "mph");
      vol = new Slider(font); crowdVol = new Slider(font); reverbAmt = new Slider(font);
      AddRow(gC, "Language", cLang);
      AddRow(gC, "First caster", cPbp);
      AddRow(gC, "Second caster", cAna);
      seatNote = NewLabel("", small);
      seatNote.ForeColor = Color.FromArgb(170, 90, 0); seatNote.MaximumSize = new Size((int)(420 * scale), 0); seatNote.Margin = new Padding(3, 0, 3, 3);
      AddRow(gC, (Label)null, seatNote);
      AddRow(gC, "Two casters", cDuo);
      AddRow(gC, "Live voices", cLive);
      AddRow(gC, "How much they talk", cChat);
      AddRow(gC, "Volume", vol.Panel);
      AddRow(gC, "Crowd on goals", cCrowd);
      AddRow(gC, "Crowd volume", crowdVol.Panel);
      AddRow(gC, "Reverb on the casters", cReverb);
      AddRow(gC, "Reverb amount", reverbAmt.Panel);
      AddRow(gC, "Shot speeds in", cUnits);
      // 2.5: your own name in the calls about you
      chName = new CheckBox { Text = "Say my name in the calls about me", AutoSize = true, Margin = new Padding(3, 12, 3, 3) };
      AddRow(gC, (Label)null, chName);
      tName = new TextBox { Width = 200, Margin = new Padding(3, 5, 3, 3) };
      tSaid = new TextBox { Width = 200, Margin = new Padding(3, 5, 3, 3) };
      AddRow(gC, "My name in the match", tName);
      AddRow(gC, "Say it like", tSaid);
      var noteN = NewLabel("Type it the way it sounds, like \"Tech Tron\". With a voice pack that hasn't recorded your name, the live voice says it just before the pack's line.", small);
      noteN.ForeColor = grey; noteN.MaximumSize = new Size((int)(420 * scale), 0); noteN.Margin = new Padding(3, 0, 3, 3);
      AddRow(gC, (Label)null, noteN);
      chName.CheckedChanged += (s, e) => { tName.Enabled = tSaid.Enabled = chName.Checked; };
      var noteC = NewLabel("Two different voice packs make two casters. Live voices are built in and say every line; a pack says the lines it recorded. The reverb is the casters' mics going through the arena's speakers and ringing round the room, like at a LAN. The casters use these settings the next time they start.", small);
      noteC.ForeColor = grey; noteC.MaximumSize = new Size((int)(580 * scale), 0); noteC.Margin = new Padding(3, 14, 3, 3);
      AddRow(gC, (Label)null, noteC);

      // ---- Voice packs
      var tabP = new TabPage("Voice packs") { UseVisualStyleBackColor = true };
      tabs.TabPages.Add(tabP);
      var gP = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, Padding = new Padding(10, 10, 10, 6) };
      tabP.Controls.Add(gP);
      Action<Control, float> addP = (ctl, pct) => {
        int r = gP.RowCount; gP.RowCount = r + 1;
        gP.RowStyles.Add(pct > 0 ? new RowStyle(SizeType.Percent, pct) : new RowStyle(SizeType.AutoSize));
        gP.Controls.Add(ctl, 0, r);
      };
      var lPacks = NewLabel("Voice packs next to the casters", head); lPacks.Margin = new Padding(0, 0, 0, 4);
      addP(lPacks, 0);
      lv = NewList(new[] { "Pack", "Language", "Lines", "Names", "Status" }, new[] { 150, 80, 70, 60, 210 });
      addP(lv, 50);
      var rowP = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill, Margin = new Padding(0, 6, 0, 6) };
      bCombine = NewButton("Combine add-ons"); bCheck = NewButton("Check for updates"); bFolder = NewButton("Open folder");
      rowP.Controls.AddRange(new Control[] { bCombine, bCheck, bFolder });
      addP(rowP, 0);
      var lUp = NewLabel("Updates and more voice packs (from GitHub)", head); lUp.Margin = new Padding(0, 6, 0, 4);
      addP(lUp, 0);
      lu = NewList(new[] { "What", "Size" }, new[] { 470, 90 });
      addP(lu, 50);
      var rowU = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill, Margin = new Padding(0, 6, 0, 0) };
      bDownload = NewButton("Download"); bPage = NewButton("Open its page");
      rowU.Controls.AddRange(new Control[] { bDownload, bPage });
      addP(rowU, 0);

      // ---- More
      var tabM = new TabPage("More") { UseVisualStyleBackColor = true };
      var gM = NewGrid(); tabM.Controls.Add(gM); tabs.TabPages.Add(tabM);
      chHub = new CheckBox { Text = "Use my RL Career Hub season (standings, form, the series)", AutoSize = true, Margin = new Padding(3, 9, 3, 3) };
      chCheck = new CheckBox { Text = "Re-record live lines that come out garbled", AutoSize = true, Margin = new Padding(3, 9, 3, 3) };
      AddRow(gM, (Label)null, chHub);
      AddRow(gM, (Label)null, chCheck);
      lVer = NewLabel("RL Career Casters", head); lVer.Margin = new Padding(3, 22, 3, 3);
      AddRow(gM, (Label)null, lVer);
      lNew = new LinkLabel { AutoSize = true, Margin = new Padding(3, 6, 3, 3), Text = "Check for updates on the Voice packs tab.", LinkArea = new LinkArea(0, 0) };
      AddRow(gM, (Label)null, lNew);
      bData = NewButton("Open the Casters folder (settings, log, saved lines)"); bData.Margin = new Padding(3, 16, 3, 3);
      AddRow(gM, (Label)null, bData);

      // ---- bottom
      var bot = new TableLayoutPanel { Dock = DockStyle.Fill, AutoSize = true, ColumnCount = 2, RowCount = 2 };
      bot.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
      bot.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
      pb = new ProgressBar { Dock = DockStyle.Fill, Height = 14, Margin = new Padding(3, 8, 3, 0), Visible = false };
      status = NewLabel("", small);
      status.ForeColor = grey; status.AutoEllipsis = true; status.AutoSize = false; status.Dock = DockStyle.Fill;
      status.TextAlign = ContentAlignment.MiddleLeft; status.Margin = new Padding(3, 4, 3, 0);
      var btns = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = new Padding(0, 6, 0, 0) };
      bSave = NewButton("Save"); bCancel = NewButton("Cancel");
      btns.Controls.AddRange(new Control[] { bSave, bCancel });
      bot.Controls.Add(pb, 0, 0); bot.SetColumnSpan(pb, 2);
      bot.Controls.Add(status, 0, 1); bot.Controls.Add(btns, 1, 1);
      root.Controls.Add(bot, 0, 1);
      AcceptButton = bSave; CancelButton = bCancel;

      // ---- what things do
      cPbp.SelectedIndexChanged += (s, e) => SeatNote();
      cAna.SelectedIndexChanged += (s, e) => SeatNote();
      cLang.SelectedIndexChanged += (s, e) => { if (S != null) FillSeats(Value(cPbp, pbpValues), Value(cAna, anaValues)); };
      lv.SelectedIndexChanged += (s, e) => UpdateButtons();
      lu.SelectedIndexChanged += (s, e) => UpdateButtons();
      bCombine.Click += (s, e) => {
        if (lv.SelectedItems.Count == 0) return;
        string name = (string)lv.SelectedItems[0].Tag;
        SetBusy(true, "Combining " + name + " and its add-ons into one pack...");
        engine.Send(new Dictionary<string, object> { { "cmd", "combine" }, { "name", name } });
      };
      bCheck.Click += (s, e) => { SetBusy(true, "Checking GitHub..."); engine.Send(new Dictionary<string, object> { { "cmd", "check" } }); };
      bFolder.Click += (s, e) => OpenFolder(Str(S, "folder"));
      bData.Click += (s, e) => OpenFolder(Str(S, "dataFolder"));
      bDownload.Click += (s, e) => Download();
      lu.DoubleClick += (s, e) => Download();
      bPage.Click += (s, e) => { var u = Selected(lu); string page = Str(u, "page"); if (page != null) Open(page); };
      lNew.LinkClicked += (s, e) => { if (lNew.Tag is string) Open((string)lNew.Tag); };
      bCancel.Click += (s, e) => Close();
      bSave.Click += (s, e) => Save();
    }

    // ------------------------------------------------------------------ helpers
    static string Str(Dictionary<string, object> d, string k) { object v; return d != null && d.TryGetValue(k, out v) && v != null ? Convert.ToString(v) : null; }
    static double Num(Dictionary<string, object> d, string k) { object v; try { return d != null && d.TryGetValue(k, out v) && v != null ? Convert.ToDouble(v) : 0; } catch { return 0; } }
    static bool Bool(Dictionary<string, object> d, string k) { object v; return d != null && d.TryGetValue(k, out v) && v is bool && (bool)v; }
    static Dictionary<string, object> Obj(Dictionary<string, object> d, string k) { object v; return d != null && d.TryGetValue(k, out v) ? v as Dictionary<string, object> : null; }
    static List<Dictionary<string, object>> List(Dictionary<string, object> d, string k) {
      var o = new List<Dictionary<string, object>>();
      object v;
      if (d != null && d.TryGetValue(k, out v) && v is IEnumerable && !(v is string))
        foreach (var x in (IEnumerable)v) { var m = x as Dictionary<string, object>; if (m != null) o.Add(m); }
      return o;
    }
    static string Fmt(double n) { return n.ToString("N0"); }
    static string Value(ComboBox c, List<string> values) { return c.SelectedIndex >= 0 && c.SelectedIndex < values.Count ? values[c.SelectedIndex] : null; }
    static void Select(ComboBox c, List<string> values, string v) {
      for (int i = 0; i < values.Count; i++) if (string.Equals(values[i], v, StringComparison.OrdinalIgnoreCase)) { c.SelectedIndex = i; return; }
      if (c.Items.Count > 0) c.SelectedIndex = 0;
    }
    static void SelectIn(ComboBox c, string[] values, string v, int fallback) {
      int i = Array.IndexOf(values, v); c.SelectedIndex = i >= 0 ? i : fallback;
    }
    static Dictionary<string, object> Selected(ListView l) { return l.SelectedItems.Count > 0 ? l.SelectedItems[0].Tag as Dictionary<string, object> : null; }
    string Lang() { return cLang.SelectedIndex == 1 ? "fr" : "en"; }
    List<Dictionary<string, object>> Packs() { return List(S, "packs"); }
    List<Dictionary<string, object>> PacksIn(string lang) { return List(S, "packs").FindAll(k => Str(k, "language") == lang); }
    static void Open(string url) { try { Process.Start(url); } catch { } }
    static void OpenFolder(string dir) { if (!string.IsNullOrEmpty(dir)) try { Process.Start("explorer.exe", "\"" + dir + "\""); } catch { } }

    // ------------------------------------------------------------------ messages from the engine
    void Pump() {
      foreach (var m in engine.Take()) OnMessage(m);
      if (engine.Ended && !closing) {
        closing = true; timer.Stop();
        if (saved) { Close(); return; }
        if (S == null) {
          string why = engine.Errors;
          SetBusy(false, "The casters stopped before the settings could load.");
          bSave.Enabled = false;
          MessageBox.Show(this, "The settings couldn't load: the casters stopped (code " + engine.ExitCode + ")." + (why.Length > 0 ? "\r\n\r\n" + (why.Length > 600 ? why.Substring(0, 600) : why) : "") + "\r\n\r\nYou can still change the settings in Casters\\config.json with Notepad.", "RL Career Casters", MessageBoxButtons.OK, MessageBoxIcon.Error);
        } else Close();
      }
    }
    void OnMessage(Dictionary<string, object> m) {
      switch (Str(m, "t")) {
        case "state": {
          bool first = S == null;
          string keepP = Value(cPbp, pbpValues), keepA = Value(cAna, anaValues);
          S = m;
          if (first) { LoadConfig(Obj(S, "config")); SetBusy(false, ""); }
          else FillSeats(keepP, keepA);
          lVer.Text = "RL Career Casters " + Str(S, "version");
          FillPacks();
          break;
        }
        case "progress":
          status.Text = Str(m, "text") ?? "";
          if (Num(m, "pct") >= 0) { pb.Style = ProgressBarStyle.Continuous; pb.Value = (int)Math.Max(0, Math.Min(100, Num(m, "pct"))); }
          break;
        case "checked": check = m; SetBusy(false, "Checked GitHub."); FillPacks(); FillUpdates(); break;
        case "done":
          SetBusy(false, Str(m, "text") ?? "");
          if (!Bool(m, "ok")) MessageBox.Show(this, Str(m, "text") ?? "", "RL Career Casters", MessageBoxButtons.OK, MessageBoxIcon.Warning);
          break;
        case "saved": saved = true; Close(); break;
        case "error":
          SetBusy(false, Str(m, "text") ?? "");
          MessageBox.Show(this, Str(m, "text") ?? "", "RL Career Casters", MessageBoxButtons.OK, MessageBoxIcon.Warning);
          break;
      }
    }

    // ------------------------------------------------------------------ filling it in
    void LoadConfig(Dictionary<string, object> c) {
      if (c == null) c = new Dictionary<string, object>();
      cLang.SelectedIndex = Str(c, "language") == "fr" ? 1 : 0;
      FillSeats(Str(c, "playByPlayPack"), Str(c, "analystPack"));
      cLive.SelectedIndex = Str(c, "playByPlay") == "female" ? 1 : 0;
      SelectIn(cChat, chatValues, Str(c, "chatter"), 2);
      SelectIn(cDuo, duoValues, Str(c, "twoCasters"), 0);
      SelectIn(cCrowd, venueValues, Str(c, "crowd"), 0);
      SelectIn(cReverb, venueValues, Str(c, "reverb"), 0);
      cUnits.SelectedIndex = Str(c, "units") == "mph" ? 1 : 0;
      chHub.Checked = Str(c, "careerHub") != "off";
      chCheck.Checked = Bool(c, "checkLines");
      chName.Checked = Bool(c, "callMyName");
      tName.Text = Str(c, "myName") ?? ""; tSaid.Text = Str(c, "myNameSaid") ?? "";
      tName.Enabled = tSaid.Enabled = chName.Checked;
      vol.Value = (int)Num(c, "volume"); crowdVol.Value = (int)Num(c, "crowdVolume"); reverbAmt.Value = (int)Num(c, "reverbLevel");
    }
    void FillSeats(string keepP, string keepA) {
      var packs = PacksIn(Lang());
      cPbp.BeginUpdate(); cAna.BeginUpdate();
      cPbp.Items.Clear(); cAna.Items.Clear();
      var p = new List<string>(); var a = new List<string>();
      cPbp.Items.Add(packs.Count > 0 ? "Newest voice pack (" + Str(packs[0], "name") + ")" : "Newest voice pack (none here in this language)"); p.Add("auto");
      cAna.Items.Add("Same voice as the first caster"); a.Add("same");
      foreach (var k in packs) {
        string who = Str(k, "caster") != null ? Str(k, "name") + ", " + Str(k, "caster") : Str(k, "name");
        string text = who + " (" + Fmt(Num(k, "lines")) + " lines)";
        cPbp.Items.Add(text); p.Add(Str(k, "name"));
        cAna.Items.Add(text); a.Add(Str(k, "name"));
      }
      cPbp.Items.Add("Live voice (built in)"); p.Add("live");
      cAna.Items.Add("Live voice (built in)"); a.Add("live");
      // a pack chosen before that isn't here now stays chosen, so saving doesn't lose it
      KeepMissing(cPbp, p, keepP); KeepMissing(cAna, a, keepA);
      pbpValues = p; anaValues = a;
      Select(cPbp, p, keepP); Select(cAna, a, keepA);
      cPbp.EndUpdate(); cAna.EndUpdate();
      SeatNote();
    }
    static void KeepMissing(ComboBox c, List<string> values, string v) {
      if (string.IsNullOrEmpty(v)) return;
      foreach (var x in values) if (string.Equals(x, v, StringComparison.OrdinalIgnoreCase)) return;
      c.Items.Insert(c.Items.Count - 1, v + " (not here)"); values.Insert(values.Count - 1, v);
    }
    // two casters need two different voices: say so when both seats would get the same one
    void SeatNote() {
      if (S == null) { seatNote.Text = ""; return; }
      string p = Value(cPbp, pbpValues), a = Value(cAna, anaValues);
      var packs = PacksIn(Lang());
      string newest = packs.Count > 0 ? Str(packs[0], "name") : "";
      string pn = p == "auto" ? newest : p, an = a == "same" ? pn : a;
      seatNote.Text = !string.IsNullOrEmpty(pn) && !string.IsNullOrEmpty(an) && !string.Equals(pn, "live", StringComparison.OrdinalIgnoreCase) && string.Equals(pn, an, StringComparison.OrdinalIgnoreCase)
        ? "One caster: both seats use the same pack. For two casters, pick a different voice pack (or the live voice) for the second caster. Add-ons are part of their pack, the same voice."
        : "";
    }
    string PackStatus(Dictionary<string, object> k) {
      int pending = (int)Num(k, "pending");
      if (pending > 0) return pending + " add-on" + (pending > 1 ? "s" : "") + " to combine";
      Dictionary<string, object> c = null;
      if (check != null) foreach (var x in List(check, "packs")) if (Str(x, "name") == Str(k, "name")) { c = x; break; }
      if (c != null && List(c, "updates").Count > 0) return "Update on GitHub";
      double miss = c != null && c.ContainsKey("missingNewest") && c["missingNewest"] != null ? Num(c, "missingNewest") : Num(k, "missing");
      if (miss > 0) return Fmt(miss) + " newer lines not recorded";
      return "Up to date";
    }
    void FillPacks() {
      string sel = lv.SelectedItems.Count > 0 ? lv.SelectedItems[0].Tag as string : null;
      lv.BeginUpdate(); lv.Items.Clear();
      var packs = Packs();
      foreach (var k in packs) {
        var it = new ListViewItem(Str(k, "name") ?? "");
        it.SubItems.Add(Str(k, "language") == "fr" ? "French" : "English");
        it.SubItems.Add(Fmt(Num(k, "lines")));
        it.SubItems.Add(Fmt(Num(k, "players") + Num(k, "teams")));
        it.SubItems.Add(PackStatus(k));
        it.Tag = Str(k, "name");
        lv.Items.Add(it);
        if (sel != null && sel == (string)it.Tag) it.Selected = true;
      }
      if (packs.Count == 0) lv.Items.Add(new ListViewItem("No voice packs here yet") { ForeColor = grey });
      lv.EndUpdate();
      UpdateButtons();
    }
    void FillUpdates() {
      lu.BeginUpdate(); lu.Items.Clear();
      if (check != null) {
        foreach (var c in List(check, "packs"))
          foreach (var u in List(c, "updates")) {
            var it = new ListViewItem("Update for " + Str(c, "name") + ": " + Str(u, "title"));
            it.SubItems.Add(Fmt(Num(u, "bytes") / 1000000) + " MB"); it.Tag = u;
            lu.Items.Add(it);
          }
        foreach (var x in List(check, "more")) {
          var it = new ListViewItem("New voice pack: " + Str(x, "name") + ". " + Str(x, "about"));
          it.SubItems.Add(Fmt(Num(x, "bytes") / 1000000) + " MB"); it.Tag = x;
          lu.Items.Add(it);
        }
        if (lu.Items.Count == 0) lu.Items.Add(new ListViewItem("Nothing new: your voice packs are up to date.") { ForeColor = grey });
        string latest = Str(check, "latest");
        if (latest != null) {
          bool newer = false;
          try { newer = new Version(latest) > new Version(Str(S, "version")); } catch { }
          if (newer) {
            string t = "RL Career Casters " + latest + " is out. Get it from GitHub";
            lNew.Text = t; lNew.LinkArea = new LinkArea(0, t.Length); lNew.Tag = Str(check, "latestUrl");
          } else { lNew.Text = "This is the newest version."; lNew.LinkArea = new LinkArea(0, 0); }
        }
      }
      lu.EndUpdate();
      UpdateButtons();
    }
    void UpdateButtons() {
      Dictionary<string, object> k = null;
      if (lv.SelectedItems.Count > 0 && lv.SelectedItems[0].Tag is string)
        foreach (var x in Packs()) if (Str(x, "name") == (string)lv.SelectedItems[0].Tag) { k = x; break; }
      bool ready = S != null && !busy;
      bCombine.Enabled = ready && k != null && Num(k, "pending") > 0;
      bCheck.Enabled = ready;
      var u = Selected(lu);
      bDownload.Enabled = ready && u != null && Str(u, "url") != null;
      bPage.Enabled = u != null && Str(u, "page") != null;
      bFolder.Enabled = bData.Enabled = S != null;
      bSave.Enabled = ready;
    }
    void SetBusy(bool b, string text) {
      busy = b;
      pb.Visible = b;
      if (b) pb.Style = ProgressBarStyle.Marquee;
      if (text != null) status.Text = text;
      UpdateButtons();
    }

    // ------------------------------------------------------------------ what the buttons do
    void Download() {
      var u = Selected(lu);
      if (u == null || Str(u, "url") == null || busy || S == null) return;
      SetBusy(true, "Downloading " + Str(u, "file") + "...");
      engine.Send(new Dictionary<string, object> { { "cmd", "download" }, { "url", Str(u, "url") }, { "file", Str(u, "file") }, { "bytes", Num(u, "bytes") } });
    }
    void Save() {
      if (S == null || busy) return;
      var cfg = new Dictionary<string, object> {
        { "language", Lang() },
        { "playByPlayPack", Value(cPbp, pbpValues) },
        { "analystPack", Value(cAna, anaValues) },
        { "playByPlay", cLive.SelectedIndex == 1 ? "female" : "male" },
        { "chatter", chatValues[Math.Max(0, cChat.SelectedIndex)] },
        { "twoCasters", duoValues[Math.Max(0, cDuo.SelectedIndex)] },
        { "volume", vol.Value },
        { "crowd", venueValues[Math.Max(0, cCrowd.SelectedIndex)] },
        { "crowdVolume", crowdVol.Value },
        { "reverb", venueValues[Math.Max(0, cReverb.SelectedIndex)] },
        { "reverbLevel", reverbAmt.Value },
        { "units", cUnits.SelectedIndex == 1 ? "mph" : "kph" },
        { "careerHub", chHub.Checked ? "auto" : "off" },
        { "checkLines", chCheck.Checked },
        { "callMyName", chName.Checked && tName.Text.Trim().Length > 0 },
        { "myName", tName.Text.Trim() },
        { "myNameSaid", tSaid.Text.Trim() },
      };
      SetBusy(true, "Saving...");
      engine.Send(new Dictionary<string, object> { { "cmd", "save" }, { "config", cfg } });
    }
  }
}
