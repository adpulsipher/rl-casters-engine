// RL Career Casters Settings (2.5): the settings window, as a small Windows program so it opens
// straight away. It shows itself first, then starts "RL Career Casters.exe --settings --headless"
// out of sight, which reads the packs and config, saves, combines and downloads: one JSON message
// a line each way (see app/settings.js). This window only shows things and asks; the one file it
// writes itself is the RunPod key for "Make a voice pack", locked to this Windows account (2.6).
//
// Built by tools/build.py (mcs, .NET Framework 4: in every Windows 10 and 11).
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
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
    Button bCombine, bCheck, bFolder, bDownload, bPage, bData, bSave, bCancel, bTest;
    bool testing;
    ProgressBar pb;
    // 2.6: Make a voice pack
    ComboBox wModel; Label wState, wInfo; Button wCheck, wGet, wDel; Dictionary<string, object> wLast; bool wTouched; string[] wSizes = { "tiny.en", "base.en", "small.en", "medium.en" };
    TextBox sName, sKey, sExtra, sExtraT, sCaster, sCasterSay; Label[] sHear = new Label[3]; bool[] sHearing = new bool[3]; Label sNamesNote; ComboBox sKind; Button sFromPack; CheckBox sOnline; CheckBox sConsent, sRemember, sHub, sHubT;
    readonly TextBox[] sClip = new TextBox[3], sText = new TextBox[3];
    readonly Label[] sClipNote = new Label[3];
    Dictionary<string, object> sClipCheck;
    List<Dictionary<string, object>> sVoices = new List<Dictionary<string, object>>();
    CheckBox sCloud, sKeep; Label sKeepNote; Button sKeepDel; ComboBox sCloudDir; List<string> sCloudPaths = new List<string>(); Button sAgain, bRecord;
    TabControl tabsCtl; TabPage tabMake;
    Button sPrice, sMake, sStop;
    Label sInfo, sState; ProgressBar sBar;
    List<string> sKindValues = new List<string>();
    Dictionary<string, object> sEstimate, sJob;
    readonly Timer studioTimer = new Timer { Interval = 5000 };
    static readonly string[] moods = { "hype", "lively", "calm" };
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
      // (resizable, 2.6: taller shows the whole voice pack tab; never smaller than it opens)
      FormBorderStyle = FormBorderStyle.Sizable;
      MaximizeBox = true;
      Load += (s, e) => {
        MinimumSize = Size;
        // and taller to start with, when the screen has room
        var wa = Screen.FromControl(this).WorkingArea;
        int h = Math.Min(wa.Height - 40, Height + (int)(200 * scale));
        if (h > Height) { Height = h; Top = Math.Max(wa.Top, wa.Top + (wa.Height - h) / 2); }
      };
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
      FormClosing += (s, e) => { closing = true; timer.Stop(); studioTimer.Stop(); StudioRemember(); engine.Quit(); };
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
      var tabs = new TabControl { Dock = DockStyle.Fill, Padding = new Point(12, 4) }; tabsCtl = tabs;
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
      bRecord = NewButton("Record missing lines");
      rowP.Controls.AddRange(new Control[] { bCombine, bRecord, bCheck, bFolder });
      addP(rowP, 0);
      var lUp = NewLabel("Updates and more voice packs (from GitHub)", head); lUp.Margin = new Padding(0, 6, 0, 4);
      addP(lUp, 0);
      lu = NewList(new[] { "What", "Size" }, new[] { 470, 90 });
      addP(lu, 50);
      var rowU = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill, Margin = new Padding(0, 6, 0, 0) };
      bDownload = NewButton("Download"); bPage = NewButton("Open its page");
      rowU.Controls.AddRange(new Control[] { bDownload, bPage });
      addP(rowU, 0);

      // ---- Make a voice pack (2.6)
      var tabS = new TabPage("Make a voice pack") { UseVisualStyleBackColor = true }; tabMake = tabS;
      var gS = NewGrid(); tabS.Controls.Add(gS); tabs.TabPages.Add(tabS);
      var introS = NewLabel("Three clips of one voice, and the casters make a whole voice pack from them on a GPU rented from RunPod with your own account. It takes a few hours and you pay RunPod for that time; the GPU is deleted when it's done.", small);
      introS.ForeColor = grey; introS.MaximumSize = new Size((int)(580 * scale), 0); introS.Margin = new Padding(3, 0, 3, 6);
      AddRow(gS, (Label)null, introS);
      sKind = NewCombo();
      AddRow(gS, "Make", sKind);
      // 2.6: an add-on without the pack's own clips: clips made from its recorded lines
      sFromPack = NewButton("Use the pack's own lines as the clips"); sFromPack.Visible = false; sFromPack.Margin = new Padding(3, 0, 3, 6);
      new ToolTip().SetToolTip(sFromPack, "When the clips the pack was made from are gone: a few of its own recorded lines for each mood, with their words already written down");
      sFromPack.Click += (s, e) => {
        if (AddonOf() == null) return;
        sFromPack.Enabled = false; sInfo.ForeColor = grey; sInfo.Text = "Making clips from " + AddonOf() + "'s own lines...";
        engine.Send(new Dictionary<string, object> { { "cmd", "studio-pack-clips" }, { "pack", AddonOf() } });
      };
      AddRow(gS, (Label)null, sFromPack);
      sName = new TextBox { Width = 260, Margin = new Padding(3, 5, 3, 3) };
      AddRow(gS, "Pack name", sName);
      // 2.6: the caster's own name, for the lines where he introduces himself ("Hey everyone, Alex here.")
      var rowN = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = new Padding(0) };
      sCaster = new TextBox { Width = 150, Margin = new Padding(3, 5, 3, 3) };
      var lSay = NewLabel("Say it like", small); lSay.Margin = new Padding(12, 8, 3, 3);
      sCasterSay = new TextBox { Width = 150, Margin = new Padding(3, 5, 3, 3) };
      rowN.Controls.AddRange(new Control[] { sCaster, lSay, sCasterSay });
      AddRow(gS, "Caster name", rowN);
      var casterNote = NewLabel("Optional: the caster introduces himself by name at the start of a broadcast (14 lines). \"Say it like\" spells it the way it sounds. With \"Record missing lines\", a name adds these to a pack that doesn't have them.", small);
      casterNote.ForeColor = grey; casterNote.MaximumSize = new Size((int)(560 * scale), 0); casterNote.Margin = new Padding(3, 0, 3, 6);
      AddRow(gS, (Label)null, casterNote);
      sCaster.TextChanged += (s, e) => { sEstimate = null; sInfo.Text = ""; StudioButtons(); };
      string[] moodNames = { "Hype clip", "Lively clip", "Calm clip" };
      for (int i = 0; i < 3; i++) {
        int k = i;
        var row = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = new Padding(0) };
        sClip[i] = new TextBox { Width = 330, ReadOnly = true, Margin = new Padding(3, 5, 3, 3) };
        var b = NewButton("Pick..."); b.Margin = new Padding(3, 3, 3, 3);
        b.Click += (s, e) => {
          using (var d = new OpenFileDialog { Title = "The " + moods[k] + " clip", Filter = "Audio (wav, mp3, m4a, aac, flac, ogg)|*.wav;*.mp3;*.m4a;*.aac;*.flac;*.ogg" })
            if (d.ShowDialog(this) == DialogResult.OK) { sClip[k].Text = d.FileName; CheckClips(); StudioButtons(); if (sText[k].Text.Trim().Length == 0) WriteDown(k); }
        };
        // play it: in whatever plays sound on this PC
        var play = NewButton("\u25B6"); play.Margin = new Padding(0, 3, 3, 3); play.AutoSize = false; play.Size = new Size((int)(34 * scale), b.Height > 0 ? b.Height : (int)(28 * scale)); play.Padding = new Padding(0);
        new ToolTip().SetToolTip(play, "Play it");
        play.Click += (s, e) => { if (File.Exists(sClip[k].Text)) Open(sClip[k].Text); };
        row.Controls.Add(sClip[i]); row.Controls.Add(b); row.Controls.Add(play);
        AddRow(gS, moodNames[i], row);
        sClipNote[i] = NewLabel("", small); sClipNote[i].MaximumSize = new Size((int)(430 * scale), 0); sClipNote[i].Margin = new Padding(3, 0, 3, 2);
        { int r = gS.RowCount; gS.RowCount = r + 1; gS.RowStyles.Add(new RowStyle(SizeType.AutoSize)); gS.Controls.Add(sClipNote[i], 1, r); }
        sText[i] = new TextBox { Width = 330, Margin = new Padding(3, 4, 3, 2) };
        var rowT = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = new Padding(0) };
        // 2.6: written down here, from the clip (Whisper on this PC)
        var wd = NewButton("Write it down"); wd.Margin = new Padding(3, 0, 3, 2);
        new ToolTip().SetToolTip(wd, "Listen to the clip and write down what's said (on this PC)");
        wd.Click += (s, e) => WriteDown(k);
        rowT.Controls.Add(sText[i]); rowT.Controls.Add(wd);
        AddRow(gS, "  What you say", rowT);
        sHear[i] = NewLabel("", small); sHear[i].ForeColor = grey; sHear[i].MaximumSize = new Size((int)(500 * scale), 0); sHear[i].Margin = new Padding(3, 0, 3, 6);
        { int r = gS.RowCount; gS.RowCount = r + 1; gS.RowStyles.Add(new RowStyle(SizeType.AutoSize)); gS.Controls.Add(sHear[i], 1, r); }
      }
      var clipNote = NewLabel("8 to 15 seconds each, one person, no music, the same mic: shouting a goal, an everyday call, a calm bit of analysis. Picking a clip writes down what's said in it, here on this PC: check it and fix any names.", small);
      clipNote.ForeColor = grey; clipNote.MaximumSize = new Size((int)(560 * scale), 0); clipNote.Margin = new Padding(3, 0, 3, 6);
      AddRow(gS, (Label)null, clipNote);
      sExtra = new TextBox { Width = 410, Height = 46, Multiline = true, ScrollBars = ScrollBars.Vertical, Margin = new Padding(3, 6, 3, 3) };
      AddRow(gS, "Extra players", sExtra);
      sExtraT = new TextBox { Width = 410, Height = 46, Multiline = true, ScrollBars = ScrollBars.Vertical, Margin = new Padding(3, 6, 3, 3) };
      AddRow(gS, "Extra teams", sExtraT);
      sNamesNote = NewLabel("", small); sNamesNote.ForeColor = grey; sNamesNote.MaximumSize = new Size((int)(560 * scale), 0); sNamesNote.Margin = new Padding(3, 0, 3, 3);
      AddRow(gS, (Label)null, sNamesNote);
      sHub = new CheckBox { Text = "Also record the players in my RL Career Hub save", AutoSize = true, Checked = false, Visible = false, Margin = new Padding(3, 4, 3, 3) };
      AddRow(gS, (Label)null, sHub);
      sHubT = new CheckBox { Text = "Also record the teams in my RL Career Hub save (not their players)", AutoSize = true, Checked = false, Visible = false, Margin = new Padding(3, 2, 3, 3) };
      AddRow(gS, (Label)null, sHubT);
      // 2.6: a pack for online play: no names, and no RL Career Hub season lines
      sOnline = new CheckBox { Text = "Online play only (no names or RL Career Hub lines: about 2,200 lines)", AutoSize = true, Checked = false, Margin = new Padding(3, 6, 3, 3) };
      new ToolTip().SetToolTip(sOnline, "Online, the teams are Blue and Orange and the players aren't in any list, so names and season lines would never be said. The live voices still say anything the pack doesn't have.");
      AddRow(gS, (Label)null, sOnline);
      sOnline.CheckedChanged += (s, e) => {
        bool on = sOnline.Checked;
        sExtra.Enabled = sExtraT.Enabled = sHub.Enabled = sHubT.Enabled = !on;
        sEstimate = null; sInfo.Text = ""; StudioButtons();
      };
      sConsent = new CheckBox { Text = "This is my voice, or the person in the clips agreed to this", AutoSize = true, Margin = new Padding(3, 6, 3, 3) };
      AddRow(gS, (Label)null, sConsent);
      sKey = new TextBox { Width = 330, UseSystemPasswordChar = true, Margin = new Padding(3, 5, 3, 3) };
      AddRow(gS, "RunPod API key", sKey);
      sRemember = new CheckBox { Text = "Remember it (locked to my Windows account)", AutoSize = true, Checked = true, Margin = new Padding(3, 3, 3, 3) };
      AddRow(gS, (Label)null, sRemember);
      var keyLink = new LinkLabel { Text = "Get a key: runpod.io > Settings > API Keys (add a few dollars of credit first)", AutoSize = true, Margin = new Padding(3, 2, 3, 6) };
      keyLink.LinkArea = new LinkArea(11, 9);
      keyLink.LinkClicked += (s, e) => Open("https://www.runpod.io/console/user/settings");
      AddRow(gS, (Label)null, keyLink);
      var rowC = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = new Padding(0, 2, 0, 0) };
      sCloud = new CheckBox { Text = "When it's done, also copy it to", AutoSize = true, Margin = new Padding(3, 8, 3, 3) };
      sCloudDir = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 280, Margin = new Padding(3, 5, 3, 3), Enabled = false };
      rowC.Controls.Add(sCloud); rowC.Controls.Add(sCloudDir);
      AddRow(gS, (Label)null, rowC);
      // 2.6: the voice model kept on RunPod storage between packs
      sKeep = new CheckBox { Text = "Keep the voice model on RunPod storage between packs", AutoSize = true, Margin = new Padding(3, 8, 3, 0) };
      AddRow(gS, (Label)null, sKeep);
      sKeepNote = NewLabel("60 GB of RunPod storage, about $4.20 a month whether or not you're making a pack, until you delete it. Each pack starts a few minutes sooner. It's in one data center, so the GPU has to come from there (Secure Cloud): if none is free there, a GPU elsewhere is used without it.", small);
      sKeepNote.ForeColor = grey; sKeepNote.MaximumSize = new Size((int)(560 * scale), 0); sKeepNote.Margin = new Padding(20, 0, 3, 3);
      AddRow(gS, (Label)null, sKeepNote);
      sKeepDel = NewButton("Delete the storage"); sKeepDel.Visible = false; sKeepDel.Margin = new Padding(20, 0, 3, 6);
      AddRow(gS, (Label)null, sKeepDel);
      sKeep.CheckedChanged += (s, e) => { sEstimate = null; sInfo.Text = ""; StudioKeepSave(); StudioButtons(); };
      sKeepDel.Click += (s, e) => {
        var st = Obj(sEstimate, "storage");
        string where = st != null ? " (" + Num(st, "size") + " GB in " + Str(st, "dc") + ")" : "";
        if (MessageBox.Show(this, "Delete your RunPod storage" + where + "?\r\n\r\nThe voice model on it is deleted for good, and nothing more is charged for it. The next pack downloads the model again (and makes new storage if the box is ticked).", "RL Career Casters", MessageBoxButtons.OKCancel, MessageBoxIcon.Warning) != DialogResult.OK) return;
        sKeepDel.Enabled = false;
        engine.Send(new Dictionary<string, object> { { "cmd", "studio-storage-delete" }, { "key", sKey.Text.Trim() } });
      };
      sCloud.CheckedChanged += (s, e) => { sCloudDir.Enabled = sCloud.Checked; if (sCloud.Checked && sCloudDir.SelectedIndex < 0) { int f = sCloudPaths.FindIndex(x => !x.StartsWith("?")); if (f >= 0) sCloudDir.SelectedIndex = f; } };
      sCloudDir.SelectionChangeCommitted += (s, e) => {
        int ci = sCloudDir.SelectedIndex;
        if (ci >= 0 && ci < sCloudPaths.Count && sCloudPaths[ci].StartsWith("?")) {
          // Google Drive isn't on this PC (or isn't running): how to get it
          string how = sCloudPaths[ci] == "?off"
            ? "Google Drive for desktop is installed but not running or not signed in. Start it from the Start menu and sign in: it adds a drive (usually G:) with My Drive in it. Then open Settings again and Google Drive shows here."
            : "Google Drive needs Google Drive for desktop (free, from Google). It adds a drive (usually G:) with My Drive in it, and anything put there is uploaded to your Google Drive.\r\n\r\nInstall it, sign in, then open Settings again and Google Drive shows here.\r\n\r\nOpen the download page now?";
          if (MessageBox.Show(this, how, "RL Career Casters", sCloudPaths[ci] == "?off" ? MessageBoxButtons.OK : MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
            Open("https://www.google.com/drive/download/");
          int first = sCloudPaths.FindIndex(x => !x.StartsWith("?"));
          sCloudDir.SelectedIndex = first;
          return;
        }
        if (sCloudDir.SelectedIndex != sCloudDir.Items.Count - 1) return; // "Another folder..."
        using (var d = new FolderBrowserDialog { Description = "Where should a copy of the voice pack go?" })
          if (d.ShowDialog(this) == DialogResult.OK) { sCloudPaths.Insert(0, d.SelectedPath); sCloudDir.Items.Insert(0, d.SelectedPath); sCloudDir.SelectedIndex = 0; }
          else sCloudDir.SelectedIndex = sCloudPaths.FindIndex(x => !x.StartsWith("?"));
      };
      var rowS = new FlowLayoutPanel { AutoSize = true, Margin = new Padding(0, 4, 0, 0) };
      sPrice = NewButton("Check the price"); sMake = NewButton("Make it"); sStop = NewButton("Stop"); sAgain = NewButton("Download again");
      sAgain.Visible = false;
      rowS.Controls.AddRange(new Control[] { sPrice, sMake, sAgain, sStop });
      AddRow(gS, (Label)null, rowS);
      sInfo = NewLabel("", small); sInfo.MaximumSize = new Size((int)(580 * scale), 0); sInfo.Margin = new Padding(3, 4, 3, 3);
      AddRow(gS, (Label)null, sInfo);
      sBar = new ProgressBar { Width = (int)(560 * scale), Height = 14, Margin = new Padding(3, 4, 3, 3), Visible = false };
      AddRow(gS, (Label)null, sBar);
      sState = NewLabel("", small); sState.MaximumSize = new Size((int)(580 * scale), 0); sState.Margin = new Padding(3, 2, 3, 3);
      AddRow(gS, (Label)null, sState);
      // room below the last line, and the scroll range redone when the messages grow, so the
      // window always scrolls down to the bottom of them
      AddRow(gS, (Label)null, new Panel { Width = 1, Height = (int)(28 * scale), Margin = new Padding(0) });
      EventHandler relayout = (s, e) => { gS.PerformLayout(); gS.AutoScrollMinSize = new Size(0, gS.GetPreferredSize(new Size(gS.ClientSize.Width, 0)).Height); };
      sState.TextChanged += relayout; sInfo.TextChanged += relayout; sBar.VisibleChanged += relayout; gS.Resize += relayout;
      sName.TextChanged += (s, e) => StudioButtons();
      sKey.TextChanged += (s, e) => { sEstimate = null; StudioButtons(); };
      sConsent.CheckedChanged += (s, e) => StudioButtons();
      sHub.CheckedChanged += (s, e) => { sEstimate = null; sInfo.Text = ""; StudioButtons(); };
      sExtra.TextChanged += (s, e) => { sEstimate = null; StudioButtons(); };
      sExtraT.TextChanged += (s, e) => { sEstimate = null; StudioButtons(); };
      sHubT.CheckedChanged += (s, e) => { sEstimate = null; sInfo.Text = ""; StudioButtons(); };
      sKind.SelectedIndexChanged += (s, e) => { sEstimate = null; sName.Enabled = sKind.SelectedIndex <= 0; sFromPack.Visible = sKind.SelectedIndex > 0; FillRemembered(); StudioButtons(); };
      sPrice.Click += (s, e) => StudioPrice();
      sMake.Click += (s, e) => StudioMake();
      sStop.Click += (s, e) => {
        bool failed = Str(sJob, "phase") == "download-failed";
        string q = failed ? "Let this pack go? The GPU that has it is deleted, and it would have to be made again." : "Stop making the pack? The GPU is deleted and what's recorded so far is lost.";
        if (MessageBox.Show(this, q, "RL Career Casters", MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes)
          engine.Send(new Dictionary<string, object> { { "cmd", "studio-cancel" }, { "key", sKey.Text.Trim() } });
      };
      sAgain.Click += (s, e) => {
        if (sKey.Text.Trim().Length == 0) { MessageBox.Show(this, "Paste your RunPod API key first.", "RL Career Casters"); return; }
        engine.Send(new Dictionary<string, object> { { "cmd", "studio-resume" }, { "key", sKey.Text.Trim() } });
      };
      bRecord.Click += (s, e) => {
        if (lv.SelectedItems.Count == 0 || !(lv.SelectedItems[0].Tag is string)) return;
        string name = (string)lv.SelectedItems[0].Tag;
        int i = sKindValues.IndexOf(name);
        if (i < 0) { MessageBox.Show(this, "Only English packs can get new lines from here.", "RL Career Casters"); return; }
        tabsCtl.SelectedTab = tabMake;
        sKind.SelectedIndex = i;
      };
      studioTimer.Tick += (s, e) => { if (!closing && S != null) engine.Send(new Dictionary<string, object> { { "cmd", "studio-status" } }); };

      // ---- More
      var tabM = new TabPage("More") { UseVisualStyleBackColor = true };
      var gM = NewGrid(); tabM.Controls.Add(gM); tabs.TabPages.Add(tabM);
      chHub = new CheckBox { Text = "Use my RL Career Hub season (standings, form, the series)", AutoSize = true, Margin = new Padding(3, 9, 3, 3) };
      chCheck = new CheckBox { Text = "Re-record live lines that come out garbled", AutoSize = true, Margin = new Padding(3, 9, 3, 3) };
      AddRow(gM, (Label)null, chHub);
      AddRow(gM, (Label)null, chCheck);
      // 2.6: the speech recognizer that writes down what's said in voice pack clips
      var wHead = NewLabel("Writing down voice pack clips", head); wHead.Margin = new Padding(3, 22, 3, 3);
      AddRow(gM, (Label)null, wHead);
      wModel = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 330, Margin = new Padding(3, 5, 3, 3) };
      wModel.Items.AddRange(new object[] { "Whisper Tiny (fastest, makes the most mistakes)", "Whisper Base (fast)", "Whisper Small (recommended)", "Whisper Medium (most accurate, slowest)" });
      wModel.SelectedIndex = 2;
      AddRow(gM, "Recognizer", wModel);
      wState = NewLabel("", small); wState.MaximumSize = new Size((int)(520 * scale), 0); wState.Margin = new Padding(3, 2, 3, 3);
      AddRow(gM, (Label)null, wState);
      var wRow = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = new Padding(0) };
      wCheck = NewButton("Check it"); wGet = NewButton("Download it"); wDel = NewButton("Delete it");
      new ToolTip().SetToolTip(wCheck, "Load it and listen to a test recording, the way a voice pack does");
      wRow.Controls.AddRange(new Control[] { wCheck, wGet, wDel });
      AddRow(gM, (Label)null, wRow);
      wInfo = NewLabel("", small); wInfo.MaximumSize = new Size((int)(520 * scale), 0); wInfo.Margin = new Padding(3, 2, 3, 3);
      AddRow(gM, (Label)null, wInfo);
      var wNote = NewLabel("Picking a clip on Make a voice pack writes down what's said in it with this (whisper.cpp, a program of its own). If it doesn't work on this PC, the line checker's recognizer does it instead (no punctuation), and then the GPU. Check it listens to a test recording.", small);
      wNote.ForeColor = grey; wNote.MaximumSize = new Size((int)(520 * scale), 0); wNote.Margin = new Padding(3, 2, 3, 3);
      AddRow(gM, (Label)null, wNote);
      wModel.SelectedIndexChanged += (s, e) => { wInfo.Text = ""; WhisperShow(); };
      wCheck.Click += (s, e) => WhisperDo("whisper-check");
      wGet.Click += (s, e) => WhisperDo("whisper-get");
      wDel.Click += (s, e) => {
        if (MessageBox.Show(this, "Delete " + wModel.Text.Split('(')[0].Trim() + " from this PC? It's downloaded again when it's next needed.", "RL Career Casters", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
        WhisperDo("whisper-delete");
      };
      tabs.SelectedIndexChanged += (s, e) => { if (tabs.SelectedTab == tabM && S != null) engine.Send(new Dictionary<string, object> { { "cmd", "whisper-info" } }); };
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
      bTest = NewButton("Test"); bSave = NewButton("Save"); bCancel = NewButton("Cancel");
      bTest.Margin = new Padding(3, 3, 18, 3);
      new ToolTip().SetToolTip(bTest, "Hear the start of a match with these settings, before saving them");
      btns.Controls.AddRange(new Control[] { bTest, bSave, bCancel });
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
      lNew.LinkClicked += (s, e) => {
        if ((lNew.Tag as string) == "update") { var st = Obj(check, "setup"); if (st != null) { var d = new Dictionary<string, object>(st); d["kind"] = "update"; UpdateCasters(d); } }
        else if (lNew.Tag is string) Open((string)lNew.Tag);
      };
      bCancel.Click += (s, e) => Close();
      bSave.Click += (s, e) => Save();
      bTest.Click += (s, e) => Test();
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
          if (first) { LoadConfig(Obj(S, "config")); SetBusy(false, ""); StudioLoad(); engine.Send(new Dictionary<string, object> { { "cmd", "studio-info" } }); }
          else FillSeats(keepP, keepA);
          FillKinds();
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
          if (Bool(m, "restart")) { saved = true; Close(); break; }
          if (!Bool(m, "ok")) MessageBox.Show(this, Str(m, "text") ?? "", "RL Career Casters", MessageBoxButtons.OK, MessageBoxIcon.Warning);
          break;
        case "saved": saved = true; Close(); break;
        case "test":
          testing = true; bTest.Text = "Stop the test";
          status.Text = "Playing a test: the start of a match with these settings (the first one takes longer while the voices load)...";
          UpdateButtons();
          break;
        case "test-done":
          testing = false; bTest.Text = "Test";
          status.Text = Bool(m, "stopped") ? "" : Num(m, "code") != 0 ? "The test stopped: " + (Str(m, "text") ?? "") : "Test finished.";
          UpdateButtons();
          break;
        case "studio-clips": sClipCheck = Obj(m, "result"); ShowClipCheck(); StudioButtons(); break;
        case "studio-heard": Heard(m); break;
        case "studio-pack-clips": {
          sFromPack.Enabled = true;
          if (Str(m, "error") != null) { sInfo.ForeColor = Color.FromArgb(170, 40, 0); sInfo.Text = Str(m, "error"); break; }
          var pc = Obj(m, "clips"); var pt = Obj(m, "texts");
          for (int i = 0; i < 3; i++) { sClip[i].Text = Str(pc, moods[i]) ?? ""; sText[i].Text = Str(pt, moods[i]) ?? ""; sHear[i].ForeColor = Color.FromArgb(20, 120, 40); sHear[i].Text = "\u2713 The pack's own lines: these are exactly the words in the clip."; }
          sInfo.ForeColor = SystemColors.ControlText; sInfo.Text = "Clips made from " + AddonOf() + "'s own lines, so the new lines match it. Press \u25B6 to hear them.";
          sEstimate = null; CheckClips(); StudioButtons();
          break;
        }
        case "whisper-info": {
          wLast = m;
          if (!Bool(m, "busy") && m.ContainsKey("text") == false && Str(m, "current") != null && !wTouched) { int ix = Array.IndexOf(wSizes, Str(m, "current")); if (ix >= 0) wModel.SelectedIndex = ix; wTouched = true; }
          WhisperShow();
          if (Str(m, "text") != null) { wInfo.Text = Str(m, "text"); wInfo.ForeColor = Bool(m, "busy") ? grey : m.ContainsKey("ok") && !Bool(m, "ok") ? Color.FromArgb(170, 40, 0) : Color.FromArgb(20, 120, 40); }
          break;
        }
        case "studio-info": {
          sJob = Obj(m, "job");
          sVoices = List(m, "voices");
          sCloudDir.Items.Clear(); sCloudPaths.Clear();
          foreach (var c in List(m, "clouds")) {
            string missing = Str(c, "missing");
            sCloudDir.Items.Add(missing == null ? Str(c, "name") + "  (" + Str(c, "path") + ")" : Str(c, "name") + (missing == "off" ? "  (not signed in: how to fix)" : "  (how to add it)"));
            sCloudPaths.Add(missing == null ? Str(c, "path") : "?" + missing);
          }
          sCloudDir.Items.Add("Another folder...");
          FillRemembered();
          StudioKeepLoad();
          int hp = (int)Num(m, "hubPlayers");
          if (hp > 0) { sHub.Text = "Also record all " + Fmt(hp) + " other players in my RL Career Hub save (a lot more lines)"; sHub.Visible = true; }
          int ht = (int)Num(m, "hubTeams");
          if (ht > 0) { sHubT.Text = "Also record the " + Fmt(ht) + " other teams in my RL Career Hub save (not their players)"; sHubT.Visible = true; }
          if (Num(m, "players") > 0) sNamesNote.Text = "Names: the " + Fmt(Num(m, "players")) + " most popular players and " + Fmt(Num(m, "teams")) + " main teams, plus any you add above (one per line or with commas; \"Name=how to say it\" to spell it out). About 150 lines a player, 210 a team.";
          StudioShow();
          break;
        }
        case "studio-status": sJob = Obj(m, "job"); StudioShow(); break;
        case "studio-storage":
          sKeepDel.Enabled = true;
          if (Str(m, "error") != null) MessageBox.Show(this, Str(m, "error"), "RL Career Casters", MessageBoxButtons.OK, MessageBoxIcon.Warning);
          else { sKeepDel.Visible = false; sEstimate = null; sInfo.ForeColor = SystemColors.ControlText; sInfo.Text = Str(m, "text") ?? ""; StudioButtons(); }
          break;
        case "studio-started":
          sJob = Obj(m, "job"); StudioShow();
          if (!Bool(m, "ok")) MessageBox.Show(this, Str(m, "text") ?? "", "RL Career Casters", MessageBoxButtons.OK, MessageBoxIcon.Warning);
          else sInfo.Text = Str(m, "text") ?? "";
          break;
        case "studio-estimate": {
          sPrice.Text = "Check the price";
          if (Str(m, "error") != null) { sEstimate = null; sInfo.ForeColor = Color.FromArgb(170, 40, 0); sInfo.Text = Str(m, "error"); }
          else {
            sEstimate = m; sInfo.ForeColor = SystemColors.ControlText;
            var best = Obj(m, "best");
            string hubNote = Bool(m, "hub") && Num(m, "withoutHub") < Num(m, "lines") ? " Without your RL Career Hub save it's " + Fmt(Num(m, "withoutHub")) + " lines." : "";
            if (best == null) sInfo.Text = Str(m, "why") == "none"
              ? "RunPod didn't list any of the GPUs the studio runs on (H200, H100). Check that your API key can read RunPod's GPU list, or try again later."
              : "The GPUs the studio runs on (H200, H100) are all taken on RunPod right now. Try again in a while.";
            else sInfo.Text = (Bool(m, "short") ? "Your RunPod balance ($" + Num(m, "balance").ToString("0.00") + ") won't cover this: add some credit on runpod.io first. " : "") + Fmt(Num(m, "lines")) + (Bool(m, "online") ? " lines (online play: no names, no season lines)." : " lines (" + Fmt(Num(m, "players")) + " player names, " + Fmt(Num(m, "teams")) + " teams).") + hubNote + " Cheapest GPU free now: " + Str(best, "name") + " at $" + Num(best, "price").ToString("0.00") + " an hour: about " + Hours(Num(best, "minutes")) + ", about $" + Num(best, "cost").ToString("0.00") + " in all. If that one's taken, the next cheapest is used." + (m.ContainsKey("balance") && m["balance"] != null && !Bool(m, "short") ? " Your RunPod balance: $" + Num(m, "balance").ToString("0.00") + "." : "");
            if (best != null) {
              var st = Obj(m, "storage");
              string more = !Bool(m, "image") ? " (The GPU installs the voice model first, about 20 minutes: the studio's ready-made setup isn't published yet.)" : "";
              if (st != null) more += " Your storage: " + Num(st, "size") + " GB in " + Str(st, "dc") + ", about $" + Num(st, "month").ToString("0.00") + " a month" + (sKeep.Checked ? (Bool(m, "storageAway") ? "; no GPU is free there now, so this one would download the model again." : ", with the voice model kept on it.") : " (not used while the box is unticked).");
              else if (sKeep.Checked) more += " The first pack makes the storage (" + Num(Obj(m, "storageNew"), "size") + " GB, about $" + Num(Obj(m, "storageNew"), "month").ToString("0.00") + " a month) and downloads the model onto it.";
              sInfo.Text += more;
            }
            sKeepDel.Visible = Obj(m, "storage") != null; sKeepDel.Enabled = true;
            if (best != null && Bool(m, "short")) sInfo.ForeColor = Color.FromArgb(170, 40, 0);
          }
          StudioButtons();
          break;
        }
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
      { int wi = Array.IndexOf(wSizes, Str(c, "whisperModel") ?? "small.en"); if (wi >= 0) { wModel.SelectedIndex = wi; wTouched = true; } }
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
    double MissingNewest(Dictionary<string, object> k) {
      if (check != null) foreach (var x in List(check, "packs")) if (Str(x, "name") == Str(k, "name") && x.ContainsKey("missingNewest") && x["missingNewest"] != null) return Num(x, "missingNewest");
      return 0;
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
        // 2.6: a newer version of the casters, installed from here
        var setup = Obj(check, "setup");
        if (setup != null && NewerOut()) {
          var it = new ListViewItem("Update RL Career Casters to " + Str(check, "latest") + " (installs it here and opens Settings again)");
          it.SubItems.Add(Fmt(Num(setup, "bytes") / 1000000) + " MB");
          var tag = new Dictionary<string, object>(setup); tag["kind"] = "update"; it.Tag = tag;
          it.Font = new Font(lu.Font, FontStyle.Bold);
          lu.Items.Add(it);
        }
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
          if (NewerOut()) {
            bool can = Obj(check, "setup") != null;
            string t = "RL Career Casters " + latest + " is out. " + (can ? "Update now" : "Get it from GitHub");
            lNew.Text = t; lNew.LinkArea = new LinkArea(t.Length - (can ? 10 : 18), can ? 10 : 18); lNew.Tag = can ? (object)"update" : Str(check, "latestUrl");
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
      if (bRecord != null) bRecord.Enabled = ready && k != null && Str(k, "language") != "fr" && (Num(k, "missing") > 0 || MissingNewest(k) > 0);
      bCheck.Enabled = ready;
      var u = Selected(lu);
      bDownload.Enabled = ready && u != null && Str(u, "url") != null;
      bPage.Enabled = u != null && Str(u, "page") != null;
      bFolder.Enabled = bData.Enabled = S != null;
      bSave.Enabled = ready;
      if (bTest != null) bTest.Enabled = ready;
    }
    void SetBusy(bool b, string text) {
      busy = b;
      pb.Visible = b;
      if (b) pb.Style = ProgressBarStyle.Marquee;
      if (text != null) status.Text = text;
      UpdateButtons();
    }

    // ------------------------------------------------------------------ what the buttons do
    bool NewerOut() {
      try { return check != null && Str(check, "latest") != null && new Version(Str(check, "latest")) > new Version(Str(S, "version")); } catch { return false; }
    }
    void UpdateCasters(Dictionary<string, object> u) {
      if (busy || S == null) return;
      if (MessageBox.Show(this, "Update RL Career Casters to " + Str(check, "latest") + "?\r\n\r\nSettings downloads it, closes, installs it here and opens again. Your settings and voice packs stay as they are. Close the casters first if they're running.", "RL Career Casters", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
      SetBusy(true, "Downloading the update...");
      engine.Send(new Dictionary<string, object> { { "cmd", "update" }, { "url", Str(u, "url") }, { "file", Str(u, "file") }, { "bytes", Num(u, "bytes") }, { "windowPid", Process.GetCurrentProcess().Id } });
    }
    void Download() {
      var u = Selected(lu);
      if (u == null || Str(u, "url") == null || busy || S == null) return;
      if (Str(u, "kind") == "update") { UpdateCasters(u); return; }
      SetBusy(true, "Downloading " + Str(u, "file") + "...");
      engine.Send(new Dictionary<string, object> { { "cmd", "download" }, { "url", Str(u, "url") }, { "file", Str(u, "file") }, { "bytes", Num(u, "bytes") } });
    }
    void Test() {
      if (S == null || busy) return;
      if (testing) { engine.Send(new Dictionary<string, object> { { "cmd", "test" }, { "stop", true } }); return; }
      engine.Send(new Dictionary<string, object> { { "cmd", "test" }, { "config", Cfg() } });
    }
    void Save() {
      if (S == null || busy) return;
      SetBusy(true, "Saving...");
      engine.Send(new Dictionary<string, object> { { "cmd", "save" }, { "config", Cfg() } });
    }
    Dictionary<string, object> Cfg() {
      return new Dictionary<string, object> {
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
        { "whisperModel", WSize() },
        { "callMyName", chName.Checked && tName.Text.Trim().Length > 0 },
        { "myName", tName.Text.Trim() },
        { "myNameSaid", tSaid.Text.Trim() },
      };
    }

    // ------------------------------------------------------------------ make a voice pack (2.6)
    static string Hours(double min) { return min < 90 ? Math.Round(min) + " minutes" : (min / 60).ToString("0.#") + " hours"; }
    bool StudioRunning() {
      string ph = Str(sJob, "phase");
      return sJob != null && ph != null && ph != "finished" && ph != "failed" && ph != "cancelled" && ph != "download-failed";
    }
    bool StudioStuck() { return Str(sJob, "phase") == "download-failed"; }
    // the clips are checked on this PC as they're picked (app/cliptest.js)
    void CheckClips() {
      var clips = new Dictionary<string, object>();
      bool any = false;
      for (int i = 0; i < 3; i++) { clips[moods[i]] = sClip[i].Text; if (sClip[i].Text.Length > 0) any = true; }
      sClipCheck = null;
      if (!any) { ShowClipCheck(); return; }
      for (int i = 0; i < 3; i++) if (sClip[i].Text.Length > 0) { sClipNote[i].ForeColor = grey; sClipNote[i].Text = "Checking..."; }
      engine.Send(new Dictionary<string, object> { { "cmd", "studio-clips" }, { "clips", clips } });
    }
    string WSize() { return wSizes[Math.Max(0, wModel.SelectedIndex)]; }
    void WhisperDo(string cmd) {
      wCheck.Enabled = wGet.Enabled = wDel.Enabled = false;
      wInfo.ForeColor = grey; wInfo.Text = cmd == "whisper-check" ? "Checking..." : cmd == "whisper-get" ? "Downloading..." : "Deleting...";
      string clip = null; for (int i = 0; i < 3; i++) if (File.Exists(sClip[i].Text)) { clip = sClip[i].Text; break; }
      engine.Send(new Dictionary<string, object> { { "cmd", cmd }, { "size", WSize() }, { "clip", clip } });
    }
    void WhisperShow() {
      if (wLast == null) return;
      Dictionary<string, object> mine = null;
      object mv; if (wLast.TryGetValue("models", out mv) && mv is IEnumerable) foreach (var o in (IEnumerable)mv) { var d = o as Dictionary<string, object>; if (d != null && Str(d, "size") == WSize()) mine = d; }
      bool busy = Bool(wLast, "busy"), have = mine != null && Bool(mine, "installed");
      wState.ForeColor = have ? Color.FromArgb(20, 120, 40) : grey;
      string eng = Str(wLast, "engine") ?? "Whisper";
      wState.Text = mine == null ? "" : have ? "\u2713 Installed (" + eng + ", " + Fmt(Num(mine, "diskMB")) + " MB on this PC)." : "Not downloaded yet (" + eng + ", about " + Fmt(Num(mine, "mb")) + " MB): it's downloaded the first time it's needed, or now with Download it.";
      if (!Bool(wLast, "checker")) wState.Text += " The line checker's recognizer (the backup) isn't downloaded yet: the casters get it the first time they start.";
      wCheck.Enabled = !busy; wGet.Enabled = !busy && !have; wDel.Enabled = !busy && have;
    }
    void WriteDown(int k) {
      if (!File.Exists(sClip[k].Text)) { sHear[k].ForeColor = Color.FromArgb(170, 40, 0); sHear[k].Text = "Pick the clip first."; return; }
      sHearing[k] = true; sHear[k].ForeColor = grey; sHear[k].Text = "Writing down what you say...";
      engine.Send(new Dictionary<string, object> { { "cmd", "studio-transcribe" }, { "size", WSize() }, { "clips", new Dictionary<string, object> { { moods[k], sClip[k].Text } } } });
    }
    void Heard(Dictionary<string, object> m) {
      string prog = Str(m, "progress");
      if (prog != null) { for (int i = 0; i < 3; i++) if (sHearing[i]) { sHear[i].ForeColor = grey; sHear[i].Text = prog; } return; }
      var got = Obj(m, "texts");
      var failed = new List<string>();
      object fv; if (m.TryGetValue("failed", out fv) && fv is IEnumerable) foreach (var f in (IEnumerable)fv) failed.Add(Convert.ToString(f));
      for (int i = 0; i < 3; i++) {
        string said = got != null ? Str(got, moods[i]) : null;
        if (said != null) {
          sHearing[i] = false;
          if (sText[i].Text.Trim().Length == 0) sText[i].Text = said;
          sHear[i].ForeColor = Color.FromArgb(20, 120, 40); sHear[i].Text = "\u2713 Written down from the clip: check it, and fix any names.";
        } else if (failed.Contains(moods[i])) {
          sHearing[i] = false;
          sHear[i].ForeColor = Color.FromArgb(170, 90, 0); sHear[i].Text = "\u26A0 Couldn't write it down here (casters.log says why). Type it, or leave it empty and the GPU will.";
        }
      }
    }
    string ClipLevel(int i) { var r = Obj(sClipCheck, moods[i]); return r == null ? null : Str(r, "level"); }
    void ShowClipCheck() {
      for (int i = 0; i < 3; i++) {
        var r = Obj(sClipCheck, moods[i]);
        if (r == null || sClip[i].Text.Length == 0) { sClipNote[i].Text = ""; continue; }
        var notes = new List<string>();
        object nv; if (r.TryGetValue("notes", out nv) && nv is IEnumerable) foreach (var n in (IEnumerable)nv) notes.Add(Convert.ToString(n));
        string lvl = Str(r, "level"), secs = Num(r, "seconds") > 0 ? Num(r, "seconds").ToString("0.0") + " s. " : "";
        sClipNote[i].ForeColor = lvl == "bad" ? Color.FromArgb(170, 40, 0) : lvl == "warn" ? Color.FromArgb(170, 90, 0) : Color.FromArgb(20, 120, 40);
        sClipNote[i].Text = (lvl == "bad" ? "\u2717 " : lvl == "warn" ? "\u26A0 " : "\u2713 ") + secs + (notes.Count > 0 ? string.Join(" ", notes.ToArray()) : "Sounds good.");
      }
    }
    // an add-on: the clips its pack was made from, if this PC made it (the same voice, or the new
    // lines sound like someone else)
    void FillRemembered() {
      string pack = AddonOf();
      if (pack == null) return;
      // the caster's name: the pack's own, or the one it was made with here
      string named = null;
      foreach (var k in Packs()) if (string.Equals(Str(k, "name"), pack, StringComparison.OrdinalIgnoreCase)) { named = Str(k, "caster"); sOnline.Checked = Bool(k, "online"); }
      foreach (var v in sVoices) if (string.Equals(Str(v, "name"), pack, StringComparison.OrdinalIgnoreCase) && Obj(v, "caster") != null) { if (named == null) named = Str(Obj(v, "caster"), "name"); sCasterSay.Text = Str(Obj(v, "caster"), "say") ?? ""; }
      sCaster.Text = named ?? "";
      foreach (var v in sVoices) {
        if (!string.Equals(Str(v, "name"), pack, StringComparison.OrdinalIgnoreCase)) continue;
        var c = Obj(v, "clips"); var tx = Obj(v, "texts");
        for (int i = 0; i < 3; i++) { sClip[i].Text = Str(c, moods[i]) ?? ""; sText[i].Text = Str(tx, moods[i]) ?? ""; }
        sInfo.ForeColor = SystemColors.ControlText; sInfo.Text = "Using the clips " + pack + " was made from.";
        CheckClips();
        return;
      }
      sInfo.ForeColor = Color.FromArgb(170, 90, 0);
      sInfo.Text = "Pick the same three clips " + pack + " was made from, so the new lines sound like the rest of it. Don't have them? \"Use the pack's own lines as the clips\".";
    }
    void FillKinds() {
      int keep = sKind.SelectedIndex; string keepV = keep >= 0 && keep < sKindValues.Count ? sKindValues[keep] : null;
      sKind.Items.Clear(); sKindValues.Clear();
      sKind.Items.Add("A new voice pack"); sKindValues.Add("");
      foreach (var k in PacksIn("en")) { sKind.Items.Add("New lines for " + Str(k, "name") + " (an add-on)"); sKindValues.Add(Str(k, "name")); }
      int i = keepV == null ? 0 : Math.Max(0, sKindValues.IndexOf(keepV));
      sKind.SelectedIndex = i;
    }
    // the key, locked to this Windows account (DPAPI): never in config.json
    string KeyFile() { string d = Str(S, "dataFolder"); return d == null ? null : Path.Combine(d, "runpod.key"); }
    static readonly byte[] keySalt = Encoding.UTF8.GetBytes("RL Career Casters studio");
    void StudioLoad() {
      try {
        string f = KeyFile();
        if (f != null && File.Exists(f)) sKey.Text = Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(f), keySalt, DataProtectionScope.CurrentUser));
      } catch { }
    }
    void StudioRemember() {
      try {
        string f = KeyFile(); if (f == null || S == null) return;
        string k = sKey.Text.Trim();
        if (sRemember.Checked && k.Length > 0) File.WriteAllBytes(f, ProtectedData.Protect(Encoding.UTF8.GetBytes(k), keySalt, DataProtectionScope.CurrentUser));
        else if (!sRemember.Checked && File.Exists(f)) File.Delete(f);
      } catch { }
    }
    string AddonOf() { int i = sKind.SelectedIndex; return i > 0 && i < sKindValues.Count ? sKindValues[i] : null; }
    void StudioPrice() {
      if (S == null || sKey.Text.Trim().Length == 0) { sInfo.Text = "Paste your RunPod API key first."; return; }
      sPrice.Text = "Checking..."; sPrice.Enabled = false;
      engine.Send(new Dictionary<string, object> { { "cmd", "studio-estimate" }, { "key", sKey.Text.Trim() }, { "addonPack", AddonOf() }, { "hub", sHub.Visible && sHub.Checked }, { "hubTeams", sHubT.Visible && sHubT.Checked }, { "extra", sExtra.Text }, { "extraTeams", sExtraT.Text }, { "keepModel", sKeep.Checked }, { "caster", sCaster.Text.Trim() }, { "online", sOnline.Checked } });
    }
    string KeepFile() { string d = Str(S, "dataFolder"); return d == null ? null : Path.Combine(d, "studio-keep-model.txt"); }
    void StudioKeepSave() { try { string f = KeepFile(); if (f == null || S == null) return; if (sKeep.Checked) File.WriteAllText(f, "yes"); else if (File.Exists(f)) File.Delete(f); } catch { } }
    void StudioKeepLoad() { try { string f = KeepFile(); if (f != null) sKeep.Checked = File.Exists(f); } catch { } }
    void StudioMake() {
      var best = Obj(sEstimate, "best");
      if (best == null) { StudioPrice(); return; }
      // (a clip with a problem is said, not refused: Make it anyway is the user's call)
      var bads = new List<string>();
      for (int i = 0; i < 3; i++) if (ClipLevel(i) == "bad") bads.Add(moods[i] + ": " + sClipNote[i].Text.Substring(2));
      if (bads.Count > 0 && MessageBox.Show(this, "These clips have a problem:\r\n\r\n" + string.Join("\r\n", bads.ToArray()) + "\r\n\r\nThe pack may not sound right. Make it anyway?", "RL Career Casters", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes) return;
      var warns = new List<string>();
      for (int i = 0; i < 3; i++) if (ClipLevel(i) == "warn") warns.Add(moods[i] + ": " + sClipNote[i].Text.Substring(2));
      string copyTo = sCloud.Checked && sCloudDir.SelectedIndex >= 0 && sCloudDir.SelectedIndex < sCloudPaths.Count && !sCloudPaths[sCloudDir.SelectedIndex].StartsWith("?") ? sCloudPaths[sCloudDir.SelectedIndex] : null;
      string what = AddonOf() != null ? "new lines for " + AddonOf() : "\"" + sName.Text.Trim() + "\"";
      string ask = "Make " + what + "?\r\n\r\nThis rents the " + Str(best, "name") + " GPU on your RunPod account at $" + Num(best, "price").ToString("0.00")
        + " an hour (or the next cheapest free GPU) for about " + Hours(Num(best, "minutes")) + ": about $" + Num(best, "cost").ToString("0.00")
        + ". It stops at " + Num(best, "maxHours") + " hours whatever happens.\r\n\r\nYou can close Settings and play: the pack appears next to the casters when it's ready, and the GPU is deleted. Keep this PC on and awake until then."
        + (copyTo != null ? "\r\n\r\nA copy goes to " + copyTo + "." : "")
        + (sKeep.Checked && Obj(sEstimate, "storage") == null ? "\r\n\r\nThis also makes your RunPod storage for the voice model: " + Num(Obj(sEstimate, "storageNew"), "size") + " GB, about $" + Num(Obj(sEstimate, "storageNew"), "month").ToString("0.00") + " a month until you delete it (\"Delete the storage\", here)." : "")
        + (warns.Count > 0 ? "\r\n\r\nThe clips could be better:\r\n" + string.Join("\r\n", warns.ToArray()) + "\r\n\r\nMake it anyway?" : "");
      if (MessageBox.Show(this, ask, "RL Career Casters", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
      StudioRemember();
      var clips = new Dictionary<string, object>(); var texts = new Dictionary<string, object>();
      for (int i = 0; i < 3; i++) { clips[moods[i]] = sClip[i].Text; texts[moods[i]] = sText[i].Text.Trim(); }
      engine.Send(new Dictionary<string, object> {
        { "cmd", "studio-start" }, { "key", sKey.Text.Trim() }, { "name", sName.Text.Trim() }, { "addonPack", AddonOf() },
        { "clips", clips }, { "texts", texts }, { "consent", sConsent.Checked }, { "maxPrice", Num(best, "price") + 1.5 }, { "copyTo", copyTo }, { "keepModel", sKeep.Checked }, { "caster", sCaster.Text.Trim() }, { "casterSay", sCasterSay.Text.Trim() }, { "whisperModel", WSize() },
      });
      sMake.Enabled = false;
    }
    void StudioShow() {
      bool run = StudioRunning();
      if (run) studioTimer.Start(); else studioTimer.Stop();
      if (sJob == null) { sState.Text = ""; sBar.Visible = false; StudioButtons(); return; }
      string ph = Str(sJob, "phase");
      // 2.6: what the casters wrote down from the clips, into the boxes left empty
      var said = Obj(sJob, "texts");
      if (said != null) for (int i = 0; i < 3; i++) if (sText[i].Text.Trim().Length == 0 && Str(said, moods[i]) != null) sText[i].Text = Str(said, moods[i]);
      double done = Num(sJob, "done"), total = Num(sJob, "total"), cost = Num(sJob, "cost");
      var sb = new StringBuilder();
      sb.Append(Str(sJob, "name") ?? "Voice pack").Append(": ").Append(Str(sJob, "message") ?? "");
      if (ph == "recording" && total > 0) sb.Append("\r\n").Append(Fmt(done)).Append(" of ").Append(Fmt(total)).Append(" lines recorded.");
      if (Str(sJob, "gpu") != null) sb.Append("\r\n").Append(Str(sJob, "gpu")).Append(" at $").Append(Num(sJob, "price").ToString("0.00")).Append(" an hour").Append(cost > 0 ? ", about $" + cost.ToString("0.00") + " so far." : ".");
      if (ph == "failed" && Bool(sJob, "deleted") == false && Str(sJob, "pod") != null) sb.Append("\r\nCheck runpod.io > Pods that the GPU is gone.");
      sState.Text = sb.ToString();
      sState.ForeColor = ph == "failed" ? Color.FromArgb(170, 40, 0) : SystemColors.ControlText;
      sBar.Visible = run;
      if (run) {
        if (ph == "recording" && total > 0) { sBar.Style = ProgressBarStyle.Continuous; sBar.Value = (int)Math.Max(0, Math.Min(100, 100 * done / total)); }
        else sBar.Style = ProgressBarStyle.Marquee;
      }
      if (ph == "finished") engine.Send(new Dictionary<string, object> { { "cmd", "state" } });
      StudioButtons();
    }
    void StudioButtons() {
      if (sMake == null) return;
      bool run = StudioRunning(), ready = S != null && !run;
      bool clips = true; foreach (var c in sClip) if (c.Text.Length == 0) clips = false;
      bool named = AddonOf() != null || sName.Text.Trim().Length > 0;
      sPrice.Enabled = ready && sKey.Text.Trim().Length > 0 && sPrice.Text != "Checking...";
      sMake.Enabled = ready && clips && named && sConsent.Checked && Obj(sEstimate, "best") != null && !Bool(sEstimate, "short");
      bool stuck = StudioStuck();
      sStop.Enabled = run || stuck;
      sStop.Visible = run || stuck;
      sStop.Text = stuck ? "Let it go" : "Stop";
      sAgain.Visible = stuck;
      sAgain.Enabled = stuck && sKey.Text.Trim().Length > 0;
    }
  }
}
