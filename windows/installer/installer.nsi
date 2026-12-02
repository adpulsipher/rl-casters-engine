; RL Career Casters Setup: installs the casters and downloads the voice packs you pick.
; Built by tools/installer.py, which stages the files and writes packs.nsh (one section
; per public voice pack in packs.json), files.nsh (what the uninstaller removes) and
; packs-license.txt. Needs NSIS 3: makensis, no extra plugins.

Unicode true
; the casters are a 64-bit program, so Setup is too
Target amd64-unicode
ManifestDPIAware true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "Sections.nsh"
!include "WinMessages.nsh"

!define APP "RL Career Casters"
!define EXE "RL Career Casters.exe"
!define SETTINGS "RL Career Casters Settings.exe"
!define ICO "RL Career Casters.ico"
!define REGKEY "Software\RL Career Casters"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\RLCareerCasters"

Name "${APP} ${VERSION}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\${APP}"
InstallDirRegKey HKCU "${REGKEY}" "InstallDir"
RequestExecutionLevel user
; not solid: a solid installer unpacks everything before its window appears
SetCompressor lzma
BrandingText " "

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "${APP} Setup"
VIAddVersionKey "CompanyName" "Alex Pulsipher"
VIAddVersionKey "LegalCopyright" "Alex Pulsipher"

; One voice pack, downloaded with curl.exe (it comes with Windows 10 1803 and later, and
; Windows 11), out of sight: no window, and its own progress bar on the Installing page.
; packs.nsh fills these in for each pack before calling DownloadPack.
Var dlUrl    ; the release download
Var dlFile   ; where it goes
Var dlAlt    ; the same pack under the name GitHub gives it, if the player downloaded it by hand
Var dlName
Var dlPage
Var dlBytes  ; its size
Var dlMB
Var dlBar    ; its progress bar and label (none when Setup runs silently)
Var dlLabel
Var dlBuf

Var pkY
Var pkText
Var pkLabel
Var pkBar
!include "${SRC}\packs.nsh"

; ------------------------------------------------------------------ pages
; The standard Windows wizard, made easier to read: Segoe UI (the Windows 10 and 11 font)
; in bigger sizes, with each page laid out again so the bigger text fits. The window
; stays its usual size. See "look" at the bottom.
!define MUI_ICON "${__FILEDIR__}\casters.ico"
!define MUI_UNICON "${__FILEDIR__}\casters.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "${__FILEDIR__}\wizard.bmp"
!define MUI_ABORTWARNING
!define MUI_CUSTOMFUNCTION_GUIINIT Look.GUIInit
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.Look.GUIInit

!define MUI_WELCOMEPAGE_TITLE "RL Career Casters ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "AI casters for your Rocket League and RL Career Hub matches.$\r$\n$\r$\nThis installs the casters and can download voice packs for them. It's all you need: the $\"Source code$\" files on GitHub are only for changing the code.$\r$\n$\r$\nClick Next to continue."
!define MUI_PAGE_CUSTOMFUNCTION_SHOW Look.Welcome
!insertmacro MUI_PAGE_WELCOME

!define MUI_PAGE_HEADER_TEXT "Choose what to install"
!define MUI_PAGE_HEADER_SUBTEXT "The casters, plus any voice packs you want."
!define MUI_COMPONENTSPAGE_TEXT_TOP "Voice packs download from GitHub after the casters are installed. Untick any you don't want."
!define MUI_COMPONENTSPAGE_TEXT_DESCRIPTION_INFO "Point at an item to see what it is."
!define MUI_PAGE_CUSTOMFUNCTION_SHOW Look.Components
!insertmacro MUI_PAGE_COMPONENTS

!define MUI_PAGE_HEADER_TEXT "Choose where to install"
!define MUI_PAGE_HEADER_SUBTEXT "Pick a folder for the casters."
!define MUI_DIRECTORYPAGE_TEXT_TOP "The casters keep their settings and voices in a Casters folder next to them, so pick a folder you own. The RL Career Hub folder works too."
!define MUI_PAGE_CUSTOMFUNCTION_SHOW Look.Directory
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE CheckDir
!insertmacro MUI_PAGE_DIRECTORY

!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipPackLicense
!define MUI_PAGE_CUSTOMFUNCTION_SHOW Look.License
!define MUI_PAGE_HEADER_TEXT "Voice pack license"
!define MUI_PAGE_HEADER_SUBTEXT "These are real people's voices, used with permission."
!define MUI_LICENSEPAGE_TEXT_TOP "How you can use the voice packs you picked:"
!define MUI_LICENSEPAGE_TEXT_BOTTOM "Click I Agree to install the casters and download the voice packs."
!insertmacro MUI_PAGE_LICENSE "${SRC}\packs-license.txt"

!define MUI_PAGE_HEADER_TEXT "Installing"
!define MUI_PAGE_HEADER_SUBTEXT "This takes a moment, longer with voice packs."
!define MUI_INSTFILESPAGE_FINISHHEADER_TEXT "Installed"
!define MUI_INSTFILESPAGE_FINISHHEADER_SUBTEXT "Click Next to finish."
!define MUI_INSTFILESPAGE_ABORTHEADER_TEXT "Not installed"
!define MUI_INSTFILESPAGE_ABORTHEADER_SUBTEXT "Setup stopped before it finished."
!define MUI_PAGE_CUSTOMFUNCTION_SHOW Look.InstFiles
!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_TITLE "The casters are ready"
!define MUI_FINISHPAGE_TEXT "Start the casters, then Rocket League. They call your matches while their window is open.$\r$\n$\r$\nThe first start takes a minute to set up."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Start RL Career Casters now"
; 2.5: the second box opens the settings (the user guide is in the Start menu)
!define MUI_FINISHPAGE_SHOWREADME ""
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Choose your casters (settings)"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION OpenSettings
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!define MUI_PAGE_CUSTOMFUNCTION_SHOW Look.Finish
!insertmacro MUI_PAGE_FINISH

!define MUI_PAGE_HEADER_TEXT "Uninstall RL Career Casters"
!define MUI_PAGE_HEADER_SUBTEXT "Remove the casters from this PC."
!define MUI_UNCONFIRMPAGE_TEXT_TOP "RL Career Casters will be removed from this folder. You can keep your voice packs and settings: Setup asks next."
!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.Look.Confirm
!insertmacro MUI_UNPAGE_CONFIRM

!define MUI_PAGE_HEADER_TEXT "Uninstalling"
!define MUI_PAGE_HEADER_SUBTEXT "Removing the casters."
!define MUI_UNINSTFILESPAGE_FINISHHEADER_TEXT "Uninstalled"
!define MUI_UNINSTFILESPAGE_FINISHHEADER_SUBTEXT "RL Career Casters was removed."
!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.Look.InstFiles
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

; ------------------------------------------------------------------ install
Section "RL Career Casters" SecApp
  SectionIn RO
  SetOutPath "$INSTDIR"
  Call CloseCasters
  File "${SRC}\${EXE}"
  File "${SRC}\${SETTINGS}"
  File "${SRC}\README.txt"
  File "${SRC}\RL Career Casters.ico"
  File "${SRC}\*.bat"
  SetOutPath "$INSTDIR\converter"
  File "${SRC}\converter\replay2stream.py"
  SetOutPath "$INSTDIR"

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${REGKEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "Alex Pulsipher"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\RL Career Casters.ico"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" "$\"$INSTDIR\Uninstall.exe$\""
  WriteRegStr HKCU "${UNKEY}" "URLInfoAbout" "https://github.com/adpulsipher/rl-casters-engine"
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" ${APPKB}

  CreateDirectory "$SMPROGRAMS\${APP}"
  CreateShortcut "$SMPROGRAMS\${APP}\${APP}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${ICO}" 0
  ; 2.5: the settings window (a program of its own, so it opens straight away)
  CreateShortcut "$SMPROGRAMS\${APP}\${APP} Settings.lnk" "$INSTDIR\${SETTINGS}" "" "$INSTDIR\${ICO}" 0
  CreateShortcut "$SMPROGRAMS\${APP}\Demo.lnk" "$INSTDIR\Demo.bat" "" "$INSTDIR\${ICO}" 0
  CreateShortcut "$SMPROGRAMS\${APP}\Demo in French.lnk" "$INSTDIR\Demo in French.bat" "" "$INSTDIR\${ICO}" 0
  CreateShortcut "$SMPROGRAMS\${APP}\User guide.lnk" "$INSTDIR\README.txt"
  CreateShortcut "$SMPROGRAMS\${APP}\Open the casters folder.lnk" "$INSTDIR"
  CreateShortcut "$SMPROGRAMS\${APP}\Uninstall.lnk" "$INSTDIR\Uninstall.exe"
SectionEnd

Section "Desktop shortcut" SecDesktop
  SetOutPath "$INSTDIR"
  CreateShortcut "$DESKTOP\${APP}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${ICO}" 0
SectionEnd

SectionGroup /e "Voice packs" SecPacks
  !insertmacro PACK_SECTIONS
SectionGroupEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecApp} "The casters, their demo and replay launchers, and the user guide."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesktop} "A shortcut to start the casters from your desktop."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecPacks} "Recorded voices for the casters. Without one they use their built-in live voices."
  !insertmacro PACK_DESCRIPTIONS
!insertmacro MUI_FUNCTION_DESCRIPTION_END

; ------------------------------------------------------------------ helpers
Function OpenSettings
  ExecShell "" "$INSTDIR\${SETTINGS}"
FunctionEnd

; the exe can't be replaced while the casters are running
Function CloseCasters
  retry:
  ${If} ${FileExists} "$INSTDIR\${EXE}"
    ClearErrors
    FileOpen $0 "$INSTDIR\${EXE}" a
    ${If} ${Errors}
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "RL Career Casters is running. Close its window, then click Retry." /SD IDCANCEL IDRETRY retry
      Abort "RL Career Casters is still running."
    ${EndIf}
    FileClose $0
  ${EndIf}
FunctionEnd

; the casters write next to themselves, which Program Files doesn't allow
Function CheckDir
  StrLen $1 "$PROGRAMFILES64"
  StrCpy $0 "$INSTDIR" $1
  StrLen $3 "$PROGRAMFILES32"
  StrCpy $2 "$INSTDIR" $3
  ${If} $0 == "$PROGRAMFILES64"
  ${OrIf} $2 == "$PROGRAMFILES32"
    MessageBox MB_OK|MB_ICONEXCLAMATION "Please pick a folder outside Program Files. The casters keep their settings and voices next to the exe, and Windows doesn't let them write there."
    Abort
  ${EndIf}
FunctionEnd

Function SkipPackLicense
  StrCpy $0 0
  !insertmacro ANY_PACK_SELECTED $0
  ${If} $0 == 0
    Abort
  ${EndIf}
FunctionEnd


!macro PACK_STATUS TEXT
  SendMessage $dlLabel ${WM_SETTEXT} 0 "STR:$dlName voice pack: ${TEXT}"
!macroend

Function DownloadPack
  ; an update from Settings (2.6) runs Setup silently: it updates the casters and leaves the
  ; voice packs as they are (Settings downloads those itself)
  ${If} ${Silent}
    Return
  ${EndIf}
  ${If} ${FileExists} "$dlFile"
  ${OrIf} ${FileExists} "$dlAlt"
    DetailPrint "The $dlName voice pack is already here."
    !insertmacro PACK_STATUS "already here"
    SendMessage $dlBar ${PBM_SETPOS} 1000 0
    Return
  ${EndIf}
  ${IfNot} ${FileExists} "$SYSDIR\curl.exe"
    DetailPrint "This version of Windows can't download the $dlName voice pack here."
    !insertmacro PACK_STATUS "download it from its page"
    MessageBox MB_OK|MB_ICONINFORMATION "This version of Windows can't download the $dlName voice pack from the installer.$\r$\n$\r$\nYour browser will open its page: download the voice pack zip there and put it in$\r$\n$INSTDIR" /SD IDOK
    ExecShell "open" "$dlPage/releases/latest"
    Return
  ${EndIf}

  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  Push $6
  Push $7
  Push $8
  Push $9
  DetailPrint "Downloading the $dlName voice pack..."
  !insertmacro PACK_STATUS "starting"
  System::Alloc 36
  Pop $dlBuf
  ; a job object: if Setup is closed, curl stops with it
  System::Call 'kernel32::CreateJobObjectW(p 0, p 0) p .r9'
  System::Alloc 144
  Pop $8
  IntPtrOp $7 $8 + 16
  System::Call '*$7(i 0x2000)'
  System::Call 'kernel32::SetInformationJobObject(p r9, i 9, p r8, i 144)'
  System::Free $8
  ; curl, started suspended with no window, put in the job, then let go
  StrCpy $5 '"$SYSDIR\curl.exe" -L --fail --silent --retry 3 --retry-delay 3 --connect-timeout 30 --speed-limit 1024 --speed-time 60 -C - -o "$dlFile.part" "$dlUrl"'
  System::Alloc 104
  Pop $8
  System::Call '*$8(i 104)'
  System::Alloc 24
  Pop $7
  System::Call 'kernel32::CreateProcessW(p 0, w r5, p 0, p 0, i 0, i 0x08000004, p 0, p 0, p r8, p r7) i .r0'
  System::Free $8
  ${If} $0 = 0
    System::Free $7
    StrCpy $0 "could not start curl"
    Goto done
  ${EndIf}
  System::Call '*$7(p .r6, p .r5)'
  System::Free $7
  System::Call 'kernel32::AssignProcessToJobObject(p r9, p r6)'
  System::Call 'kernel32::ResumeThread(p r5)'
  System::Call 'kernel32::CloseHandle(p r5)'
  wait:
    System::Call 'kernel32::WaitForSingleObject(p r6, i 400) i .r0'
    ${If} $0 = 258
      Call DownloadProgress
      Goto wait
    ${EndIf}
  System::Call 'kernel32::GetExitCodeProcess(p r6, *i .r0)'
  System::Call 'kernel32::CloseHandle(p r6)'
  done:
  System::Call 'kernel32::CloseHandle(p r9)'
  System::Free $dlBuf

  ${If} $0 == 0
    Rename "$dlFile.part" "$dlFile"
    DetailPrint "Downloaded the $dlName voice pack."
    !insertmacro PACK_STATUS "downloaded"
    SendMessage $dlBar ${PBM_SETPOS} 1000 0
  ${Else}
    DetailPrint "The $dlName voice pack didn't download (error $0)."
    !insertmacro PACK_STATUS "didn't download"
    SendMessage $dlBar ${PBM_SETSTATE} 2 0
    MessageBox MB_YESNO|MB_ICONEXCLAMATION "The $dlName voice pack didn't download (error $0). The casters work without it, using their live voices. Running Setup again picks up where it stopped.$\r$\n$\r$\nOpen the voice pack's page to download it yourself?" /SD IDNO IDNO +2
    ExecShell "open" "$dlPage/releases/latest"
  ${EndIf}
  Pop $9
  Pop $8
  Pop $7
  Pop $6
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; how much of the pack is down so far: its bar, and "312 of 749 MB"
Function DownloadProgress
  Push $0
  Push $1
  Push $2
  Push $3
  System::Call 'kernel32::GetFileAttributesExW(w "$dlFile.part", i 0, p $dlBuf) i .r0'
  ${If} $0 <> 0
    IntPtrOp $0 $dlBuf + 28
    System::Call '*$0(i .r1, i .r2)'
    System::Int64Op $1 << 32
    Pop $1
    System::Int64Op $2 & 0xFFFFFFFF
    Pop $2
    System::Int64Op $1 | $2
    Pop $1
    System::Int64Op $1 * 1000
    Pop $2
    System::Int64Op $2 / $dlBytes
    Pop $2
    ${If} $2 > 1000
      StrCpy $2 1000
    ${EndIf}
    SendMessage $dlBar ${PBM_SETPOS} $2 0
    System::Int64Op $1 / 1000000
    Pop $1
    !insertmacro PACK_STATUS "$1 of $dlMB MB"
  ${EndIf}
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; ------------------------------------------------------------------ uninstall
Section "Uninstall"
  retry:
  ${If} ${FileExists} "$INSTDIR\${EXE}"
    ClearErrors
    FileOpen $0 "$INSTDIR\${EXE}" a
    ${If} ${Errors}
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "RL Career Casters is running. Close its window, then click Retry." /SD IDCANCEL IDRETRY retry
      Abort "RL Career Casters is still running."
    ${EndIf}
    FileClose $0
  ${EndIf}

  Delete "$INSTDIR\${EXE}"
  Delete "$INSTDIR\${SETTINGS}"
  Delete "$INSTDIR\README.txt"
  Delete "$INSTDIR\${ICO}"
  Delete "$INSTDIR\onnxruntime.dll"
  Delete "$INSTDIR\onnxruntime_providers_shared.dll"
  !insertmacro DELETE_BATS
  Delete "$INSTDIR\converter\replay2stream.py"
  RMDir "$INSTDIR\converter"
  Delete "$INSTDIR\Uninstall.exe"

  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete your voice packs and the Casters folder?$\r$\n$\r$\nThe Casters folder has your settings, saved lines and downloaded voices. Click No to keep them for next time." /SD IDNO IDNO keep
    Delete "$INSTDIR\RL Career Casters Voice Pack - *.zip"
    Delete "$INSTDIR\RL.Career.Casters.Voice.Pack.-.*.zip"
    Delete "$INSTDIR\*.zip.part"
    RMDir /r "$INSTDIR\Casters"
  keep:
  RMDir "$INSTDIR"

  Delete "$DESKTOP\${APP}.lnk"
  RMDir /r "$SMPROGRAMS\${APP}"
  DeleteRegKey HKCU "${UNKEY}"
  DeleteRegKey HKCU "${REGKEY}"
SectionEnd


; ------------------------------------------------------------------ look
; Fonts are set and controls moved when each page opens. Positions are in dialog units,
; the same units as the window itself, so the layout keeps its size at any display scale.
Var fBody   ; Segoe UI 10: page text
Var fSmall  ; Segoe UI 9: buttons, small print
Var fHead   ; Segoe UI Semibold 11: the page title in the header
Var fBig    ; Segoe UI Semibold 16: welcome and finish titles
Var lkPage
Var lkHwnd
Var lkX
Var lkY
Var lkW
Var lkH

; move control ID on the current page to X,Y (W x H), in dialog units
!macro LOOK_MOVE ID X Y W H
  GetDlgItem $lkHwnd $lkPage ${ID}
  !insertmacro LOOK_MOVEH $lkHwnd ${X} ${Y} ${W} ${H}
!macroend
!macro LOOK_MOVEH HWND X Y W H
  StrCpy $lkHwnd ${HWND}
  StrCpy $lkX ${X}
  StrCpy $lkY ${Y}
  StrCpy $lkW ${W}
  StrCpy $lkH ${H}
  !ifdef __UNINSTALL__
    Call un.Look.Move
  !else
    Call Look.Move
  !endif
!macroend
!macro LOOK_HIDE ID
  GetDlgItem $lkHwnd $lkPage ${ID}
  ShowWindow $lkHwnd ${SW_HIDE}
!macroend
!macro LOOK_FONT ID FONT
  GetDlgItem $lkHwnd $lkPage ${ID}
  SendMessage $lkHwnd ${WM_SETFONT} ${FONT} 1
!macroend

!macro LOOK_FUNCTIONS UN
Function ${UN}Look.Move
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  IntOp $3 $lkX + $lkW
  IntOp $4 $lkY + $lkH
  System::Call '*(i $lkX, i $lkY, i r3, i r4) p.r0'
  System::Call 'user32::MapDialogRect(p $lkPage, p r0)'
  System::Call '*$0(i .r1, i .r2, i .r3, i .r4)'
  System::Free $0
  IntOp $3 $3 - $1
  IntOp $4 $4 - $2
  System::Call 'user32::SetWindowPos(p $lkHwnd, p 0, i r1, i r2, i r3, i r4, i 0x14)'
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; every control on the page in the page font
Function ${UN}Look.AllFonts
  Push $0
  FindWindow $0 "" "" $lkPage
  ${DoWhile} $0 <> 0
    SendMessage $0 ${WM_SETFONT} $fBody 1
    FindWindow $0 "" "" $lkPage $0
  ${Loop}
  Pop $0
FunctionEnd

Function ${UN}Look.GUIInit
  CreateFont $fBody "Segoe UI" 10 400
  CreateFont $fSmall "Segoe UI" 9 400
  CreateFont $fHead "Segoe UI Semibold" 11 600
  CreateFont $fBig "Segoe UI Semibold" 16 600
  StrCpy $lkPage $HWNDPARENT
  !insertmacro LOOK_FONT 1037 $fHead
  !insertmacro LOOK_FONT 1038 $fSmall
  !insertmacro LOOK_FONT 1 $fSmall
  !insertmacro LOOK_FONT 2 $fSmall
  !insertmacro LOOK_FONT 3 $fSmall
  !insertmacro LOOK_MOVE 1037 10 4 280 14
  !insertmacro LOOK_MOVE 1038 15 19 275 14
FunctionEnd

Function ${UN}Look.InstFiles
  FindWindow $lkPage "#32770" "" $HWNDPARENT
  Call ${UN}Look.AllFonts
  !insertmacro LOOK_MOVE 1006 0 0 300 12
  !insertmacro LOOK_MOVE 1004 0 14 300 10
  !insertmacro LOOK_FONT 1016 $fSmall
  !ifdef __UNINSTALL__
    !insertmacro LOOK_MOVE 1027 0 29 70 15
    !insertmacro LOOK_MOVE 1016 0 29 300 111
  !else
    Call Look.PackRows
  !endif
FunctionEnd
!macroend
!insertmacro LOOK_FUNCTIONS ""
!insertmacro LOOK_FUNCTIONS "un."

Function Look.Welcome
  SendMessage $mui.WelcomePage.Title ${WM_SETFONT} $fBig 1
  SendMessage $mui.WelcomePage.Text ${WM_SETFONT} $fBody 1
FunctionEnd

Function Look.Finish
  StrCpy $lkPage $mui.FinishPage
  SendMessage $mui.FinishPage.Title ${WM_SETFONT} $fBig 1
  SendMessage $mui.FinishPage.Text ${WM_SETFONT} $fBody 1
  SendMessage $mui.FinishPage.Run ${WM_SETFONT} $fBody 1
  SendMessage $mui.FinishPage.ShowReadme ${WM_SETFONT} $fBody 1
  !insertmacro LOOK_MOVEH $mui.FinishPage.Text 120 45 195 70
  !insertmacro LOOK_MOVEH $mui.FinishPage.Run 120 122 195 13
  !insertmacro LOOK_MOVEH $mui.FinishPage.ShowReadme 120 139 195 13
FunctionEnd

Function Look.Components
  FindWindow $lkPage "#32770" "" $HWNDPARENT
  Call Look.AllFonts
  ; one list, wide enough for the names, with the description beside it
  !insertmacro LOOK_HIDE 1021
  !insertmacro LOOK_HIDE 1022
  !insertmacro LOOK_HIDE 1017
  !insertmacro LOOK_MOVE 1006 0 0 300 24
  !insertmacro LOOK_MOVE 1032 0 29 168 97
  !insertmacro LOOK_MOVE 1042 176 25 124 101
  !insertmacro LOOK_MOVE 1043 183 37 111 86
  !insertmacro LOOK_MOVE 1023 0 129 300 11
  !insertmacro LOOK_FONT 1023 $fSmall
  ; the list in the Explorer style Windows uses: no dotted lines, rows sized for the font
  GetDlgItem $0 $lkPage 1032
  SendMessage $0 0x111B -1 0
  System::Call 'uxtheme::SetWindowTheme(p r0, w "Explorer", p 0)'
  System::Call 'user32::GetWindowLongW(p r0, i -16) i .r1'
  IntOp $1 $1 & 0xFFFFFFFD
  System::Call 'user32::SetWindowLongW(p r0, i -16, i r1)'
  System::Call 'user32::InvalidateRect(p r0, p 0, i 1)'
FunctionEnd

Function Look.Directory
  FindWindow $lkPage "#32770" "" $HWNDPARENT
  Call Look.AllFonts
  !insertmacro LOOK_MOVE 1006 0 0 300 46
  !insertmacro LOOK_MOVE 1020 0 52 300 38
  !insertmacro LOOK_MOVE 1019 10 66 216 15
  !insertmacro LOOK_MOVE 1001 232 65 58 17
  !insertmacro LOOK_MOVE 1023 0 115 300 11
  !insertmacro LOOK_MOVE 1024 0 128 300 11
  !insertmacro LOOK_FONT 1023 $fSmall
  !insertmacro LOOK_FONT 1024 $fSmall
FunctionEnd

Function Look.License
  FindWindow $lkPage "#32770" "" $HWNDPARENT
  Call Look.AllFonts
  !insertmacro LOOK_MOVE 1040 0 0 300 12
  !insertmacro LOOK_MOVE 1000 0 14 300 97
  !insertmacro LOOK_MOVE 1006 0 115 300 25
  ; the license text: Segoe UI 10 (sizes here are in twips, 200 = 10 pt)
  GetDlgItem $0 $lkPage 1000
  System::Call '*(i 92, i 0xA0000000, i 0, i 200, i 0, i 0, &i1 0, &i1 0, &w32 "Segoe UI", &i2 0) p.r1'
  SendMessage $0 0x444 4 $1
  System::Free $1
FunctionEnd

Function un.Look.Confirm
  FindWindow $lkPage "#32770" "" $HWNDPARENT
  Call un.Look.AllFonts
  !insertmacro LOOK_MOVE 1006 0 0 300 30
  !insertmacro LOOK_MOVE 1029 0 35 300 12
  !insertmacro LOOK_MOVE 1000 0 49 300 15
FunctionEnd

; a label and a progress bar for each voice pack being downloaded, under Setup's own bar
Function Look.PackRow
  System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x5000000C, i 0, i 0, i 0, i 0, p $lkPage, p 0, p 0, p 0) p .s'
  Pop $pkLabel
  SendMessage $pkLabel ${WM_SETFONT} $fBody 1
  SendMessage $pkLabel ${WM_SETTEXT} 0 "STR:$pkText"
  !insertmacro LOOK_MOVEH $pkLabel 0 $pkY 300 12
  IntOp $pkY $pkY + 13
  System::Call 'user32::CreateWindowExW(i 0, w "msctls_progress32", w "", i 0x50000000, i 0, i 0, i 0, i 0, p $lkPage, p 0, p 0, p 0) p .s'
  Pop $pkBar
  SendMessage $pkBar 0x406 0 1000
  !insertmacro LOOK_MOVEH $pkBar 0 $pkY 300 9
  IntOp $pkY $pkY + 15
FunctionEnd

Function Look.PackRows
  StrCpy $pkY 31
  !insertmacro PACK_ROWS
  IntOp $pkY $pkY + 2
  IntOp $0 140 - $pkY
  !insertmacro LOOK_MOVE 1027 0 $pkY 70 15
  !insertmacro LOOK_MOVE 1016 0 $pkY 300 $0
FunctionEnd
