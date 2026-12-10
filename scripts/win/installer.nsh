!include "nsProcess.nsh"
!include "getProcessInfo.nsh"

; electron-builder hides install details by default. Override it at script
; scope so users can see the detailed progress log during installation.
ShowInstDetails show

Var pid

; Use the conventional per-user app directory for a first install. Windows may
; redirect the User Programs known folder to another drive; LOCALAPPDATA keeps
; the default on the current user's system drive. Existing installations keep
; their registered path so upgrades do not create a second copy.
!macro customInit
  ${if} $installMode == "CurrentUser"
  ${andIf} $perUserInstallationFolder == ""
  ${andIf} $perMachineInstallationFolder == ""
    StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${PRODUCT_FILENAME}"
  ${endIf}
!macroend

; electron-builder initially points generated shortcuts at the executable's
; embedded icon. Repoint both links to the original multi-resolution ICO so
; Windows Explorer does not select a low-resolution EXE frame or stale square
; cached image. This also runs during upgrades, refreshing existing shortcuts.
!macro customInstall
  ${if} ${FileExists} "$newDesktopLink"
    CreateShortCut "$newDesktopLink" "$appExe" "" "$INSTDIR\resources\app-icon-glass.ico" 0 SW_SHOWNORMAL "" "${PRODUCT_NAME}"
  ${endIf}
  ${if} ${FileExists} "$newStartMenuLink"
    CreateShortCut "$newStartMenuLink" "$appExe" "" "$INSTDIR\resources\app-icon-glass.ico" 0 SW_SHOWNORMAL "" "${PRODUCT_NAME}"
  ${endIf}
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

; The default NSIS process check matches every process launched from INSTDIR.
; Match VibeStudio.exe by name as well so a standalone uninstaller does not
; mistake itself for the application it is trying to close.
!macro VIBESTUDIO_FIND_APP_PROCESS _FILE _RETURN
  ${if} $IsPowerShellAvailable == 0
    nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -C "$$processes = Get-CimInstance -ClassName Win32_Process | Where-Object { $$_.Name -ieq '${_FILE}' -and $$_.Path -and $$_.Path.StartsWith('$INSTDIR', 'CurrentCultureIgnoreCase') }; if ($$processes.Count -gt 0) { exit 0 } else { exit 1 }"`
    Pop ${_RETURN}
  ${else}
    nsExec::Exec `"$CmdPath" /C tasklist /FI "IMAGENAME eq ${_FILE}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${_FILE}\""`
    Pop ${_RETURN}
  ${endIf}
!macroend

; Request a normal window close first, then force-close leftover processes from
; this installation only. This keeps updates from sitting in repeated retries.
!macro customCheckAppRunning
  ${GetProcessInfo} 0 $pid $1 $2 $3 $4
  ${if} $3 != "${APP_EXECUTABLE_FILENAME}"
    !insertmacro IS_POWERSHELL_AVAILABLE
    !insertmacro VIBESTUDIO_FIND_APP_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
    ${if} $R0 == 0
      DetailPrint "Requesting ${PRODUCT_NAME} to close gracefully."
      !insertmacro nsProcess::CloseProcess "${APP_EXECUTABLE_FILENAME}" $R1
      StrCpy $R1 0

      waitForVibeStudio:
        Sleep 500
        !insertmacro VIBESTUDIO_FIND_APP_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
        ${if} $R0 == 0
          IntOp $R1 $R1 + 1
          ${if} $R1 < 10
            Goto waitForVibeStudio
          ${else}
            DetailPrint "${PRODUCT_NAME} did not close gracefully; stopping its processes before updating."
            !insertmacro KILL_PROCESS "${APP_EXECUTABLE_FILENAME}" 1
            Sleep 750
            !insertmacro VIBESTUDIO_FIND_APP_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
            ${if} $R0 == 0
              DetailPrint "${PRODUCT_NAME} is still running; using the standard installer recovery."
              !insertmacro _CHECK_APP_RUNNING
            ${else}
              DetailPrint "${PRODUCT_NAME} processes stopped."
            ${endIf}
          ${endIf}
        ${else}
          DetailPrint "${PRODUCT_NAME} closed gracefully."
        ${endIf}
    ${endIf}
  ${endIf}
!macroend

; Keep VibeStudio's installation-local data folder when updating or uninstalling.
; Remove the app files in place so updates work even when $PLUGINSDIR is on a
; different drive from a user-selected install folder.
!macro customRemoveFiles
  SetOutPath "$TEMP"
  Delete "$INSTDIR\*.*"
  FindFirst $0 $1 "$INSTDIR\*.*"
  vibeStudioRemoveFilesLoop:
    StrCmp $1 "" vibeStudioRemoveFilesDone
    StrCmp $1 "." vibeStudioRemoveFilesNext
    StrCmp $1 ".." vibeStudioRemoveFilesNext
    StrCmp $1 "data" vibeStudioRemoveFilesNext
    RMDir /r "$INSTDIR\$1"
    Delete "$INSTDIR\$1"
  vibeStudioRemoveFilesNext:
    FindNext $0 $1
    Goto vibeStudioRemoveFilesLoop
  vibeStudioRemoveFilesDone:
  FindClose $0
  RMDir "$INSTDIR"
!macroend
