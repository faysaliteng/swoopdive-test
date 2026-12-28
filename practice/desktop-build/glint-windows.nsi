; Current-user installer for an independent, unsigned x64 build.
; setup-win.py generates install-files.nsh and remove-files.nsh from verified files.
Unicode true
RequestExecutionLevel user
ManifestSupportedOS all
ManifestDPIAware true
SetCompressor zlib
CRCCheck force
!include MUI2.nsh
!include x64.nsh
!define TITLE "Glint Motion Lab"
!define APPDIR "$LOCALAPPDATA\Programs\GlintMotionLab-r6"
!define PROGRAM "glint-motion-lab.exe"
!define MENU "$SMPROGRAMS\Glint Motion Lab (r6).lnk"
!define ENTRY "Software\Microsoft\Windows\CurrentVersion\Uninstall\GlintMotionLab-r6"
Name "${TITLE}"
Caption "${TITLE} Setup"
BrandingText "Independent development build   /   0.14.1-r6"
InstallDir "${APPDIR}"
OutFile "Glint-Motion-Lab-Setup-0.14.1-r6-x64.exe"
ShowInstDetails show
ShowUninstDetails show
VIProductVersion "0.14.1.6"
VIAddVersionKey "ProductName" "${TITLE}"
VIAddVersionKey "FileDescription" "${TITLE} Setup (x64)"
VIAddVersionKey "ProductVersion" "0.14.1-r6"
VIAddVersionKey "FileVersion" "0.14.1.6"
VIAddVersionKey "LegalCopyright" "MIT licensed fork. Original notices included."
!define MUI_ICON "glint.ico"
!define MUI_UNICON "glint.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Install ${TITLE} for Windows x64"
!define MUI_WELCOMEPAGE_TEXT "This unsigned development build is based on SwoopDive. It installs for your Windows account and adds a Start menu shortcut.$\r$\n$\r$\nThe app can interact with your desktop. Review its permissions before using it. Voice models download separately.$\r$\n$\r$\nSetup will use $INSTDIR."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "notice.txt"
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TEXT "Open Glint Motion Lab (r6) from Start. Choose Job, Motion vision, then Start practice.$\r$\n$\r$\nYou can uninstall through Windows Settings. Your profile and downloaded models will stay on this computer."
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ${IfNot} ${IsNativeAMD64}
    MessageBox MB_ICONSTOP|MB_OK "This build requires x64 Windows." /SD IDOK
    Abort
  ${EndIf}
  SetShellVarContext current
  SetRegView 64
  StrCpy $INSTDIR "${APPDIR}"
  ReadRegStr $0 HKCU "${ENTRY}" "UninstallString"
  StrCmp $0 "" 0 present
  IfFileExists "${MENU}" present
  IfFileExists "$INSTDIR\*.*" present
  Return
  present:
    MessageBox MB_ICONSTOP|MB_OK "An installation or shortcut already exists. Close Glint Motion Lab and uninstall r6 in Windows Settings before reinstalling. Setup will not overwrite existing files." /SD IDOK
    Abort
FunctionEnd

Section "Application"
  SetShellVarContext current
  SetRegView 64
  StrCpy $INSTDIR "${APPDIR}"
  CreateDirectory "$LOCALAPPDATA\Programs"
  ; Require our own newly created directory, including for unattended setup.
  System::Call 'kernel32::CreateDirectoryW(w "$INSTDIR", p 0) i.r0'
  StrCmp $0 1 +2
    Abort "Cannot create a new installation directory. Check the path and permissions."
  SetOutPath "$INSTDIR"
  SetOverwrite on
  ClearErrors
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  IfErrors 0 +2
    Abort "Unable to create the uninstaller."
  !include "install-files.nsh"
  IfErrors failure
  SetOutPath "$INSTDIR"
  CreateShortCut "${MENU}" "$INSTDIR\${PROGRAM}" "" "$INSTDIR\glint.ico" 0
  WriteRegStr HKCU "${ENTRY}" "DisplayName" "${TITLE} (r6)"
  WriteRegStr HKCU "${ENTRY}" "DisplayVersion" "0.14.1-r6"
  WriteRegStr HKCU "${ENTRY}" "DisplayIcon" "$INSTDIR\glint.ico"
  WriteRegStr HKCU "${ENTRY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${ENTRY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${ENTRY}" "EstimatedSize" ${KB}
  WriteRegDWORD HKCU "${ENTRY}" "NoModify" 1
  WriteRegDWORD HKCU "${ENTRY}" "NoRepair" 1
  IfErrors failure done
  failure:
    Abort "Setup was incomplete. Close Glint Motion Lab and run Uninstall.exe in its installation folder before retrying."
  done:
SectionEnd

Function un.onInit
  SetShellVarContext current
  SetRegView 64
  StrCmp $INSTDIR "${APPDIR}" +2
    Abort "Unexpected installation folder."
FunctionEnd

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  StrCpy $INSTDIR "${APPDIR}"
  SetOutPath "$TEMP"
  ; Avoid partial removal when the executable is in use.
  ClearErrors
  Delete "$INSTDIR\${PROGRAM}"
  IfErrors locked
  !include "remove-files.nsh"
  IfErrors locked
  Delete "${MENU}"
  DeleteRegKey HKCU "${ENTRY}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Goto done
  locked:
    Abort "Some application files are in use. Exit Glint Motion Lab from the tray and retry uninstalling."
  done:
SectionEnd
