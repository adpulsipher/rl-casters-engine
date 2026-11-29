# RL Career Casters Settings: the window. Started by "RL Career Casters.exe" --settings,
# which sends it what it needs on stdin and does what it asks (one JSON message a line;
# see settings.js). It only shows things and asks: nothing here changes a file itself.
param([string]$Icon = '')
$ErrorActionPreference = 'Stop'
# a few Windows calls, declared directly (Add-Type would compile C# every time: a second or two)
$script:native = $null
try {
  $asm = [AppDomain]::CurrentDomain.DefineDynamicAssembly((New-Object System.Reflection.AssemblyName 'CastersNative'), [System.Reflection.Emit.AssemblyBuilderAccess]::Run)
  $tb = $asm.DefineDynamicModule('CastersNative').DefineType('CastersNative.Win', 'Public, Class')
  foreach ($f in @(
      @('SetProcessDPIAware', 'user32.dll', [bool], [Type[]]@()),
      @('GetConsoleWindow', 'kernel32.dll', [IntPtr], [Type[]]@()),
      @('ShowWindow', 'user32.dll', [bool], [Type[]]@([IntPtr], [int])),
      @('GetConsoleProcessList', 'kernel32.dll', [uint32], [Type[]]@([uint32[]], [uint32])))) {
    $m = $tb.DefinePInvokeMethod($f[0], $f[1], [System.Reflection.MethodAttributes]'Public, Static, PinvokeImpl',
      [System.Reflection.CallingConventions]::Standard, $f[2], $f[3],
      [System.Runtime.InteropServices.CallingConvention]::Winapi, [System.Runtime.InteropServices.CharSet]::Auto)
    $m.SetImplementationFlags([System.Reflection.MethodImplAttributes]::PreserveSig)
  }
  $script:native = $tb.CreateType()
} catch {}
# the console this shares with the exe (opened by the Settings shortcut) has nothing to show:
# hide it, unless someone else is using it too (started from a Command Prompt)
try {
  $h = $script:native::GetConsoleWindow()
  $list = New-Object 'uint32[]' 8
  if ($h -ne [IntPtr]::Zero -and $script:native::GetConsoleProcessList($list, 8) -le 2) { [void]$script:native::ShowWindow($h, 0) }
} catch {}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
try { [void]$script:native::SetProcessDPIAware() } catch {}
[System.Windows.Forms.Application]::EnableVisualStyles()
try { [System.Windows.Forms.Application]::SetCompatibleTextRenderingDefault($false) } catch {}

# list columns are in pixels and don't grow with the display scale on their own
$script:scale = 1.0
try { $g = [System.Drawing.Graphics]::FromHwnd([IntPtr]::Zero); $script:scale = $g.DpiX / 96.0; $g.Dispose() } catch {}

$utf8 = New-Object System.Text.UTF8Encoding($false)
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf8)
$stdout = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $utf8)
$stdout.AutoFlush = $true
function Send($o) { $stdout.WriteLine((ConvertTo-Json $o -Compress -Depth 6)) }

# (what the exe sends first is read once the window is built: the two get ready side by side)
$script:S = $null
$script:check = $null
$script:saved = $false

try {
  # ---------------------------------------------------------------- look
  $font = New-Object System.Drawing.Font('Segoe UI', 10)
  $small = New-Object System.Drawing.Font('Segoe UI', 9)
  $head = New-Object System.Drawing.Font('Segoe UI Semibold', 11)
  $grey = [System.Drawing.Color]::FromArgb(96, 96, 96)
  $pad = { param($l, $t, $r, $b) New-Object System.Windows.Forms.Padding($l, $t, $r, $b) }

  $form = New-Object System.Windows.Forms.Form
  $form.SuspendLayout()
  $form.AutoScaleDimensions = New-Object System.Drawing.SizeF(96, 96)
  $form.AutoScaleMode = [System.Windows.Forms.AutoScaleMode]::Dpi
  $form.Font = $font
  $form.Text = 'RL Career Casters Settings'
  $form.ClientSize = New-Object System.Drawing.Size(640, 580)
  $form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedDialog
  $form.MaximizeBox = $false
  $form.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
  if ($Icon -and (Test-Path $Icon)) { try { $form.Icon = New-Object System.Drawing.Icon($Icon) } catch {} }

  function New-Label([string]$text, $f = $null) {
    $l = New-Object System.Windows.Forms.Label
    $l.Text = $text; $l.AutoSize = $true
    if ($f) { $l.Font = $f }
    $l.Margin = (& $pad 3 9 12 3)
    return $l
  }
  function New-Combo([string[]]$items) {
    $c = New-Object System.Windows.Forms.ComboBox
    $c.DropDownStyle = [System.Windows.Forms.ComboBoxStyle]::DropDownList
    $c.Width = 360
    $c.Margin = (& $pad 3 5 3 3)
    foreach ($i in $items) { [void]$c.Items.Add($i) }
    return $c
  }
  function New-Button([string]$text) {
    $b = New-Object System.Windows.Forms.Button
    $b.Text = $text; $b.AutoSize = $true
    $b.AutoSizeMode = [System.Windows.Forms.AutoSizeMode]::GrowAndShrink
    $b.Padding = (& $pad 10 2 10 2)
    $b.Margin = (& $pad 3 3 6 3)
    return $b
  }
  function New-Grid() {
    $t = New-Object System.Windows.Forms.TableLayoutPanel
    $t.Dock = [System.Windows.Forms.DockStyle]::Fill
    $t.ColumnCount = 2
    [void]$t.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle([System.Windows.Forms.SizeType]::AutoSize)))
    [void]$t.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle([System.Windows.Forms.SizeType]::Percent, 100)))
    $t.Padding = (& $pad 12 12 12 12)
    $t.AutoScroll = $true
    return $t
  }
  function Add-Row($t, [string]$text, $ctl) {
    $r = $t.RowCount
    $t.RowCount = $r + 1
    [void]$t.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::AutoSize)))
    if ($text) { $t.Controls.Add((New-Label $text), 0, $r); $t.Controls.Add($ctl, 1, $r) }
    else { $t.Controls.Add($ctl, 0, $r); $t.SetColumnSpan($ctl, 2) }
  }
  function New-Slider([int]$value) {
    $p = New-Object System.Windows.Forms.FlowLayoutPanel
    $p.AutoSize = $true; $p.WrapContents = $false; $p.Margin = (& $pad 0 0 0 0)
    $tb = New-Object System.Windows.Forms.TrackBar
    $tb.Minimum = 0; $tb.Maximum = 100; $tb.TickFrequency = 10; $tb.SmallChange = 5; $tb.LargeChange = 10
    $tb.Width = 300; $tb.Value = [Math]::Max(0, [Math]::Min(100, $value))
    $lab = New-Object System.Windows.Forms.Label
    $lab.AutoSize = $true; $lab.Margin = (& $pad 6 10 3 3); $lab.Text = "$($tb.Value)"
    $tb.Add_ValueChanged({ $lab.Text = "$($tb.Value)" }.GetNewClosure())
    $p.Controls.Add($tb); $p.Controls.Add($lab)
    return @{ panel = $p; bar = $tb }
  }

  # ---------------------------------------------------------------- the window
  $root = New-Object System.Windows.Forms.TableLayoutPanel
  $root.Dock = [System.Windows.Forms.DockStyle]::Fill
  $root.ColumnCount = 1; $root.RowCount = 2
  $root.Padding = (& $pad 10 10 10 6)
  [void]$root.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::Percent, 100)))
  [void]$root.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::AutoSize)))
  $form.Controls.Add($root)

  $tabs = New-Object System.Windows.Forms.TabControl
  $tabs.Dock = [System.Windows.Forms.DockStyle]::Fill
  $tabs.Padding = New-Object System.Drawing.Point(12, 4)
  $root.Controls.Add($tabs, 0, 0)

  # ---- Casters
  $tabC = New-Object System.Windows.Forms.TabPage; $tabC.Text = 'Casters'; $tabC.UseVisualStyleBackColor = $true
  $gC = New-Grid; $tabC.Controls.Add($gC); [void]$tabs.TabPages.Add($tabC)
  $cLang = New-Combo @('English', ('Fran' + [char]0x00E7 + 'ais (French)'))
  $cPbp = New-Combo @()
  $cAna = New-Combo @()
  $cLive = New-Combo @('Male play-by-play, female analyst', 'Female play-by-play, male analyst')
  $cChat = New-Combo @('Big moments only', 'Quiet', 'Normal (broadcast pace)', 'Chatty')
  $chatValues = @('sparse', 'quiet', 'normal', 'chatty')
  $vol = New-Slider 0
  $venueItems = @('At LAN events (Worlds, Majors)', 'Every match', 'Off')
  $venueValues = @('lan', 'always', 'off')
  $cCrowd = New-Combo $venueItems
  $crowdVol = New-Slider 0
  $cReverb = New-Combo $venueItems
  $reverbAmt = New-Slider 0
  $cUnits = New-Combo @('km/h', 'mph')
  $cDuo = New-Combo @('Both call the game, taking turns', 'One on play-by-play, one on analysis')
  $duoValues = @('both', 'roles')
  Add-Row $gC 'Language' $cLang
  Add-Row $gC 'First caster' $cPbp
  Add-Row $gC 'Second caster' $cAna
  $seatNote = New-Label '' $small
  $seatNote.ForeColor = [System.Drawing.Color]::FromArgb(170, 90, 0); $seatNote.MaximumSize = New-Object System.Drawing.Size(420, 0); $seatNote.Margin = (& $pad 3 0 3 3)
  Add-Row $gC $null $seatNote
  Add-Row $gC 'Two casters' $cDuo
  Add-Row $gC 'Live voices' $cLive
  Add-Row $gC 'How much they talk' $cChat
  Add-Row $gC 'Volume' $vol.panel
  Add-Row $gC 'Crowd on goals' $cCrowd
  Add-Row $gC 'Crowd volume' $crowdVol.panel
  Add-Row $gC 'Reverb on the casters' $cReverb
  Add-Row $gC 'Reverb amount' $reverbAmt.panel
  Add-Row $gC 'Shot speeds in' $cUnits
  $noteC = New-Label 'Two different voice packs make two casters. Live voices are built in and say every line; a pack says the lines it recorded. The reverb is the casters' mics going through the arena's speakers and ringing round the room, like at a LAN. The casters use these settings the next time they start.' $small
  $noteC.ForeColor = $grey; $noteC.MaximumSize = New-Object System.Drawing.Size(580, 0); $noteC.Margin = (& $pad 3 14 3 3)
  Add-Row $gC $null $noteC

  # ---- Voice packs
  $tabP = New-Object System.Windows.Forms.TabPage; $tabP.Text = 'Voice packs'; $tabP.UseVisualStyleBackColor = $true
  [void]$tabs.TabPages.Add($tabP)
  $gP = New-Object System.Windows.Forms.TableLayoutPanel
  $gP.Dock = [System.Windows.Forms.DockStyle]::Fill; $gP.ColumnCount = 1; $gP.Padding = (& $pad 10 10 10 6)
  $tabP.Controls.Add($gP)
  function Add-P($ctl, [string]$size = 'AutoSize', [float]$pct = 0) {
    $r = $gP.RowCount; $gP.RowCount = $r + 1
    if ($size -eq 'Percent') { [void]$gP.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::Percent, $pct))) }
    else { [void]$gP.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::AutoSize))) }
    $gP.Controls.Add($ctl, 0, $r)
  }
  function New-List([string[]]$cols, [int[]]$widths) {
    $lv = New-Object System.Windows.Forms.ListView
    $lv.View = [System.Windows.Forms.View]::Details
    $lv.FullRowSelect = $true; $lv.HideSelection = $false; $lv.MultiSelect = $false
    $lv.HeaderStyle = [System.Windows.Forms.ColumnHeaderStyle]::Nonclickable
    $lv.Dock = [System.Windows.Forms.DockStyle]::Fill
    for ($i = 0; $i -lt $cols.Count; $i++) { [void]$lv.Columns.Add($cols[$i], [int]($widths[$i] * $script:scale)) }
    return $lv
  }
  $lPacks = New-Label 'Voice packs next to the casters' $head
  $lPacks.Margin = (& $pad 0 0 0 4)
  Add-P $lPacks
  $lv = New-List @('Pack', 'Language', 'Lines', 'Names', 'Status') @(150, 80, 70, 60, 210)
  Add-P $lv 'Percent' 50
  $rowP = New-Object System.Windows.Forms.FlowLayoutPanel; $rowP.AutoSize = $true; $rowP.Dock = [System.Windows.Forms.DockStyle]::Fill; $rowP.Margin = (& $pad 0 6 0 6)
  $bCombine = New-Button 'Combine add-ons'
  $bCheck = New-Button 'Check for updates'
  $bFolder = New-Button 'Open folder'
  $rowP.Controls.AddRange(@($bCombine, $bCheck, $bFolder))
  Add-P $rowP
  $lUp = New-Label 'Updates and more voice packs (from GitHub)' $head
  $lUp.Margin = (& $pad 0 6 0 4)
  Add-P $lUp
  $lu = New-List @('What', 'Size') @(470, 90)
  Add-P $lu 'Percent' 50
  $rowU = New-Object System.Windows.Forms.FlowLayoutPanel; $rowU.AutoSize = $true; $rowU.Dock = [System.Windows.Forms.DockStyle]::Fill; $rowU.Margin = (& $pad 0 6 0 0)
  $bDownload = New-Button 'Download'
  $bPage = New-Button 'Open its page'
  $rowU.Controls.AddRange(@($bDownload, $bPage))
  Add-P $rowU

  # ---- More
  $tabM = New-Object System.Windows.Forms.TabPage; $tabM.Text = 'More'; $tabM.UseVisualStyleBackColor = $true
  $gM = New-Grid; $tabM.Controls.Add($gM); [void]$tabs.TabPages.Add($tabM)
  $chHub = New-Object System.Windows.Forms.CheckBox
  $chHub.Text = 'Use my RL Career Hub season (standings, form, the series)'; $chHub.AutoSize = $true; $chHub.Margin = (& $pad 3 9 3 3)
  $chCheck = New-Object System.Windows.Forms.CheckBox
  $chCheck.Text = 'Re-record live lines that come out garbled'; $chCheck.AutoSize = $true; $chCheck.Margin = (& $pad 3 9 3 3)
  Add-Row $gM $null $chHub
  Add-Row $gM $null $chCheck
  $lVer = New-Label "RL Career Casters" $head
  $lVer.Margin = (& $pad 3 22 3 3)
  Add-Row $gM $null $lVer
  $lNew = New-Object System.Windows.Forms.LinkLabel
  $lNew.AutoSize = $true; $lNew.Margin = (& $pad 3 6 3 3); $lNew.Text = 'Check for updates on the Voice packs tab.'
  $lNew.LinkArea = New-Object System.Windows.Forms.LinkArea(0, 0)
  Add-Row $gM $null $lNew
  $bData = New-Button 'Open the Casters folder (settings, log, saved lines)'
  $bData.Margin = (& $pad 3 16 3 3)
  Add-Row $gM $null $bData

  # ---- bottom
  $bot = New-Object System.Windows.Forms.TableLayoutPanel
  $bot.Dock = [System.Windows.Forms.DockStyle]::Fill; $bot.AutoSize = $true; $bot.ColumnCount = 2; $bot.RowCount = 2
  [void]$bot.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle([System.Windows.Forms.SizeType]::Percent, 100)))
  [void]$bot.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle([System.Windows.Forms.SizeType]::AutoSize)))
  $pb = New-Object System.Windows.Forms.ProgressBar
  $pb.Dock = [System.Windows.Forms.DockStyle]::Fill; $pb.Height = 14; $pb.Margin = (& $pad 3 8 3 0); $pb.Visible = $false
  $status = New-Label '' $small
  $status.ForeColor = $grey; $status.AutoEllipsis = $true; $status.AutoSize = $false; $status.Dock = [System.Windows.Forms.DockStyle]::Fill
  $status.TextAlign = [System.Drawing.ContentAlignment]::MiddleLeft; $status.Margin = (& $pad 3 4 3 0)
  $btns = New-Object System.Windows.Forms.FlowLayoutPanel; $btns.AutoSize = $true; $btns.WrapContents = $false; $btns.Margin = (& $pad 0 6 0 0)
  $bSave = New-Button 'Save'
  $bCancel = New-Button 'Cancel'
  $btns.Controls.AddRange(@($bSave, $bCancel))
  $bot.Controls.Add($pb, 0, 0); $bot.SetColumnSpan($pb, 2)
  $bot.Controls.Add($status, 0, 1); $bot.Controls.Add($btns, 1, 1)
  $root.Controls.Add($bot, 0, 1)
  $form.AcceptButton = $bSave
  $form.CancelButton = $bCancel

  # ---------------------------------------------------------------- filling it in
  function Lang() { if ($cLang.SelectedIndex -eq 1) { 'fr' } else { 'en' } }
  function Fmt([double]$n) { '{0:N0}' -f $n }
  $script:pbpValues = @(); $script:anaValues = @()
  function Select-Value($combo, $values, [string]$v) {
    for ($i = 0; $i -lt $values.Count; $i++) { if ([string]$values[$i] -ieq $v) { $combo.SelectedIndex = $i; return } }
    if ($combo.Items.Count) { $combo.SelectedIndex = 0 }
  }
  function Get-Value($combo, $values) { if ($combo.SelectedIndex -ge 0 -and $combo.SelectedIndex -lt $values.Count) { [string]$values[$combo.SelectedIndex] } else { $null } }
  function Fill-Seats([string]$keepP, [string]$keepA) {
    $lang = Lang
    $packs = @($script:S.packs | Where-Object { $_.language -eq $lang })
    $cPbp.Items.Clear(); $cAna.Items.Clear()
    $p = New-Object System.Collections.ArrayList; $a = New-Object System.Collections.ArrayList
    if ($packs.Count) { [void]$cPbp.Items.Add("Newest voice pack ($($packs[0].name))") } else { [void]$cPbp.Items.Add('Newest voice pack (none here in this language)') }
    [void]$p.Add('auto')
    [void]$cAna.Items.Add('Same voice as the first caster'); [void]$a.Add('same')
    foreach ($k in $packs) {
      $who = if ($k.caster) { "$($k.name), $($k.caster)" } else { $k.name }
      [void]$cPbp.Items.Add("$who ($(Fmt $k.lines) lines)"); [void]$p.Add($k.name)
      [void]$cAna.Items.Add("$who ($(Fmt $k.lines) lines)"); [void]$a.Add($k.name)
    }
    [void]$cPbp.Items.Add('Live voice (built in)'); [void]$p.Add('live')
    [void]$cAna.Items.Add('Live voice (built in)'); [void]$a.Add('live')
    # a pack chosen before that isn't here now stays chosen, so saving doesn't lose it
    foreach ($pair in @(@($cPbp, $p, $keepP), @($cAna, $a, $keepA))) {
      $v = [string]$pair[2]
      if ($v -and -not ($pair[1] | Where-Object { [string]$_ -ieq $v })) { [void]$pair[0].Items.Insert($pair[0].Items.Count - 1, "$v (not here)"); $pair[1].Insert($pair[1].Count - 1, $v) }
    }
    $script:pbpValues = $p; $script:anaValues = $a
    Select-Value $cPbp $p $keepP
    Select-Value $cAna $a $keepA
  }
  function Pack-Status($k) {
    if ($k.pending -gt 0) { return "$($k.pending) add-on$(if ($k.pending -gt 1) {'s'}) to combine" }
    $c = $null
    if ($script:check) { $c = @($script:check.packs | Where-Object { $_.name -eq $k.name })[0] }
    if ($c -and $c.updates -and @($c.updates).Count) { return 'Update on GitHub' }
    $miss = if ($c -and $c.missingNewest -ne $null) { [int]$c.missingNewest } else { [int]$k.missing }
    if ($miss -gt 0) { return "$(Fmt $miss) newer lines not recorded" }
    return 'Up to date'
  }
  function Fill-Packs() {
    $sel = if ($lv.SelectedItems.Count) { $lv.SelectedItems[0].Tag } else { $null }
    $lv.BeginUpdate(); $lv.Items.Clear()
    foreach ($k in @($script:S.packs)) {
      $it = New-Object System.Windows.Forms.ListViewItem([string]$k.name)
      [void]$it.SubItems.Add($(if ($k.language -eq 'fr') { 'French' } else { 'English' }))
      [void]$it.SubItems.Add((Fmt $k.lines))
      [void]$it.SubItems.Add((Fmt ($k.players + $k.teams)))
      [void]$it.SubItems.Add((Pack-Status $k))
      $it.Tag = [string]$k.name
      [void]$lv.Items.Add($it)
      if ($sel -and $it.Tag -eq $sel) { $it.Selected = $true }
    }
    if (-not @($script:S.packs).Count) {
      $it = New-Object System.Windows.Forms.ListViewItem('No voice packs here yet')
      $it.ForeColor = $grey; [void]$lv.Items.Add($it)
    }
    $lv.EndUpdate()
    Update-Buttons
  }
  function Fill-Updates() {
    $m = $script:check
    $lu.BeginUpdate(); $lu.Items.Clear()
    if ($m) {
      foreach ($c in @($m.packs)) {
        foreach ($u in @($c.updates)) {
          if (-not $u) { continue }
          $it = New-Object System.Windows.Forms.ListViewItem("Update for $($c.name): $($u.title)")
          [void]$it.SubItems.Add("$(Fmt ($u.bytes / 1000000)) MB"); $it.Tag = $u
          [void]$lu.Items.Add($it)
        }
      }
      foreach ($x in @($m.more)) {
        if (-not $x) { continue }
        $it = New-Object System.Windows.Forms.ListViewItem("New voice pack: $($x.name). $($x.about)")
        [void]$it.SubItems.Add("$(Fmt ($x.bytes / 1000000)) MB"); $it.Tag = $x
        [void]$lu.Items.Add($it)
      }
      if (-not $lu.Items.Count) {
        $it = New-Object System.Windows.Forms.ListViewItem('Nothing new: your voice packs are up to date.')
        $it.ForeColor = $grey; [void]$lu.Items.Add($it)
      }
      if ($m.latest) {
        $newer = $false
        try { $newer = ([version]$m.latest) -gt ([version]$script:S.version) } catch {}
        if ($newer) {
          $t = "RL Career Casters $($m.latest) is out. Get it from GitHub"
          $lNew.Text = $t; $lNew.LinkArea = New-Object System.Windows.Forms.LinkArea(0, $t.Length); $lNew.Tag = $m.latestUrl
        } else { $lNew.Text = 'This is the newest version.'; $lNew.LinkArea = New-Object System.Windows.Forms.LinkArea(0, 0) }
      }
    }
    $lu.EndUpdate()
    Update-Buttons
  }
  $script:busy = $false
  function Update-Buttons() {
    $k = if ($lv.SelectedItems.Count -and $lv.SelectedItems[0].Tag) { @($script:S.packs | Where-Object { $_.name -eq $lv.SelectedItems[0].Tag })[0] } else { $null }
    $bCombine.Enabled = (-not $script:busy) -and $k -and ($k.pending -gt 0)
    $bCheck.Enabled = -not $script:busy
    $u = if ($lu.SelectedItems.Count) { $lu.SelectedItems[0].Tag } else { $null }
    $bDownload.Enabled = (-not $script:busy) -and $u -and $u.url
    $bPage.Enabled = [bool]($u -and $u.page)
    $bSave.Enabled = -not $script:busy
  }
  function Set-Busy([bool]$b, [string]$text = '') {
    $script:busy = $b
    $pb.Visible = $b
    if ($b) { $pb.Style = [System.Windows.Forms.ProgressBarStyle]::Marquee }
    if ($text) { $status.Text = $text }
    Update-Buttons
  }
  function Load-Config($c) {
    $cLang.SelectedIndex = $(if ($c.language -eq 'fr') { 1 } else { 0 })
    Fill-Seats ([string]$c.playByPlayPack) ([string]$c.analystPack)
    $cLive.SelectedIndex = $(if ($c.playByPlay -eq 'female') { 1 } else { 0 })
    $i = [array]::IndexOf($chatValues, [string]$c.chatter); $cChat.SelectedIndex = $(if ($i -ge 0) { $i } else { 2 })
    $i = [array]::IndexOf($duoValues, [string]$c.twoCasters); $cDuo.SelectedIndex = $(if ($i -ge 0) { $i } else { 0 })
    $i = [array]::IndexOf($venueValues, [string]$c.crowd); $cCrowd.SelectedIndex = $(if ($i -ge 0) { $i } else { 0 })
    $i = [array]::IndexOf($venueValues, [string]$c.reverb); $cReverb.SelectedIndex = $(if ($i -ge 0) { $i } else { 0 })
    $cUnits.SelectedIndex = $(if ($c.units -eq 'mph') { 1 } else { 0 })
    $chHub.Checked = ($c.careerHub -ne 'off')
    $chCheck.Checked = [bool]$c.checkLines
  }
  function On-Message($m) {
    switch ([string]$m.t) {
      'state' {
        $keepP = Get-Value $cPbp $script:pbpValues; $keepA = Get-Value $cAna $script:anaValues
        $script:S = $m; Fill-Packs; Fill-Seats $keepP $keepA
      }
      'progress' {
        $status.Text = [string]$m.text
        if ([int]$m.pct -ge 0) { $pb.Style = [System.Windows.Forms.ProgressBarStyle]::Continuous; $pb.Value = [Math]::Min(100, [int]$m.pct) }
      }
      'checked' { $script:check = $m; Set-Busy $false 'Checked GitHub.'; Fill-Packs; Fill-Updates }
      'done' {
        Set-Busy $false ([string]$m.text)
        if (-not $m.ok) { [void][System.Windows.Forms.MessageBox]::Show($form, [string]$m.text, 'RL Career Casters', 'OK', 'Warning') }
      }
      'saved' { $script:saved = $true; $form.Close() }
      'error' { Set-Busy $false ([string]$m.text); [void][System.Windows.Forms.MessageBox]::Show($form, [string]$m.text, 'RL Career Casters', 'OK', 'Warning') }
    }
  }

  # ---------------------------------------------------------------- what the buttons do
  # two casters need two different voices: say so when both seats would get the same one
  function Seat-Note {
    $p = Get-Value $cPbp $script:pbpValues; $a = Get-Value $cAna $script:anaValues
    $packs = @($script:S.packs | Where-Object { $_.language -eq (Lang) })
    $newest = $(if ($packs.Count) { [string]$packs[0].name } else { '' })
    $pn = $(if ($p -eq 'auto') { $newest } else { $p }); $an = $(if ($a -eq 'same') { $pn } else { $a })
    $seatNote.Text = $(if ($pn -and $an -and $pn -ine 'live' -and $pn -ieq $an) { "One caster: both jobs use the same pack. For two casters, pick a different voice pack (or the live voice) for the second caster. Add-ons are part of their pack, the same voice." } else { '' })
  }
  $cPbp.Add_SelectedIndexChanged({ Seat-Note })
  $cAna.Add_SelectedIndexChanged({ Seat-Note })
  $cLang.Add_SelectedIndexChanged({ Fill-Seats (Get-Value $cPbp $script:pbpValues) (Get-Value $cAna $script:anaValues) })
  $lv.Add_SelectedIndexChanged({ Update-Buttons })
  $lu.Add_SelectedIndexChanged({ Update-Buttons })
  $bCombine.Add_Click({
    $name = $lv.SelectedItems[0].Tag
    Set-Busy $true "Combining $name and its add-ons into one pack..."
    Send @{ cmd = 'combine'; name = [string]$name }
  })
  $bCheck.Add_Click({ Set-Busy $true 'Checking GitHub...'; Send @{ cmd = 'check' } })
  $bFolder.Add_Click({ Start-Process explorer.exe ('"' + $script:S.folder + '"') })
  $bData.Add_Click({ Start-Process explorer.exe ('"' + $script:S.dataFolder + '"') })
  $doDownload = {
    $u = if ($lu.SelectedItems.Count) { $lu.SelectedItems[0].Tag } else { $null }
    if (-not $u -or -not $u.url -or $script:busy) { return }
    Set-Busy $true "Downloading $($u.file)..."
    Send @{ cmd = 'download'; url = [string]$u.url; file = [string]$u.file; bytes = [double]$u.bytes }
  }
  $bDownload.Add_Click($doDownload)
  $lu.Add_DoubleClick($doDownload)
  $bPage.Add_Click({ $u = $lu.SelectedItems[0].Tag; if ($u.page) { Start-Process ([string]$u.page) } })
  $lNew.Add_LinkClicked({ if ($lNew.Tag) { Start-Process ([string]$lNew.Tag) } })
  $bCancel.Add_Click({ $form.Close() })
  $bSave.Add_Click({
    $cfg = @{
      language       = Lang
      playByPlayPack = Get-Value $cPbp $script:pbpValues
      analystPack    = Get-Value $cAna $script:anaValues
      playByPlay     = $(if ($cLive.SelectedIndex -eq 1) { 'female' } else { 'male' })
      chatter        = $chatValues[[Math]::Max(0, $cChat.SelectedIndex)]
      twoCasters     = $duoValues[[Math]::Max(0, $cDuo.SelectedIndex)]
      volume         = $vol.bar.Value
      crowd          = $venueValues[[Math]::Max(0, $cCrowd.SelectedIndex)]
      crowdVolume    = $crowdVol.bar.Value
      reverb         = $venueValues[[Math]::Max(0, $cReverb.SelectedIndex)]
      reverbLevel    = $reverbAmt.bar.Value
      units          = $(if ($cUnits.SelectedIndex -eq 1) { 'mph' } else { 'kph' })
      careerHub      = $(if ($chHub.Checked) { 'auto' } else { 'off' })
      checkLines     = $chCheck.Checked
    }
    Set-Busy $true 'Saving...'
    Send @{ cmd = 'save'; config = $cfg }
  })
  $form.Add_FormClosing({ try { Send @{ cmd = 'quit' } } catch {} })
  $form.Add_Shown({
    # come up in front, normal size, even if started from a minimized window
    $form.WindowState = [System.Windows.Forms.FormWindowState]::Normal
    $form.TopMost = $true; $form.Activate(); $form.TopMost = $false
    try { Send @{ cmd = 'ready' } } catch {}
  })

  # messages from the casters, read without holding up the window (from after the first one)
  $script:task = $null
  $timer = New-Object System.Windows.Forms.Timer
  $timer.Interval = 120
  $timer.Add_Tick({
    try {
      while ($script:task -and $script:task.IsCompleted) {
        $line = $script:task.Result
        if ($null -eq $line) { $script:task = $null; $timer.Stop(); if (-not $script:saved) { $form.Close() }; return }
        $script:task = $stdin.ReadLineAsync()
        if ($line.Trim().StartsWith('{')) { On-Message (ConvertFrom-Json $line) }
      }
    } catch { $status.Text = 'Error: ' + $_.Exception.Message }
  })

  $first = $stdin.ReadLine()
  if (-not $first) { exit 1 }
  $script:S = ConvertFrom-Json $first
  $script:task = $stdin.ReadLineAsync()
  $lVer.Text = "RL Career Casters $($S.version)"
  foreach ($pair in @(@($vol, $S.config.volume), @($crowdVol, $S.config.crowdVolume), @($reverbAmt, $S.config.reverbLevel))) {
    $pair[0].bar.Value = [Math]::Max(0, [Math]::Min(100, [int]$pair[1]))
  }
  Load-Config $S.config
  Fill-Packs
  $form.ResumeLayout($false)
  $form.PerformLayout()
  $timer.Start()
  [void]$form.ShowDialog()
  $timer.Stop()
} catch {
  $msg = $_.Exception.Message + ' (line ' + $_.InvocationInfo.ScriptLineNumber + ')'
  [Console]::Error.WriteLine('settings window: ' + $msg)
  try { [void][System.Windows.Forms.MessageBox]::Show('The settings window hit a problem: ' + $msg + "`r`n`r`nYou can still change the settings in Casters\config.json with Notepad.", 'RL Career Casters', 'OK', 'Error') } catch {}
  exit 1
}
