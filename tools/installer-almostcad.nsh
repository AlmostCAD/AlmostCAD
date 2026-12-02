; AlmostCAD installer additions (electron-builder `nsis.include`, see tools/build-installer.mjs).
;
; AlmostCAD has its own app id (com.jdfab.almostcad), so Windows sees it as a NEW program: electron-builder's stock
; "uninstall the old version first" step only looks for its own id and leaves the JDCAD install it replaces. Two things
; are done here:
;
;  1. customInit: electron-builder's per-user default folder is %LOCALAPPDATA%\Programs\<package.json name> = ...\jdcad,
;     which is the JDCAD folder (Windows does not tell the case apart). It becomes ...\AlmostCAD, unless a /D= switch or
;     a recorded earlier AlmostCAD install named another folder.
;  2. customInstall (after the new files are in): when %LOCALAPPDATA%\Programs\JDCAD\Uninstall JDCAD.exe exists, run it
;     silently and wait. It is run the way electron-builder runs its own old uninstaller (installUtil.nsh,
;     uninstallOldVersion): a COPY in the installer's temp folder (so the file in the folder can be removed too),
;     "/S /KEEP_APP_DATA /currentuser --updated _?=<its folder>". "_?=" makes it run in place and ExecWait really wait.
;     "/S" = silent: it first closes a JDCAD.exe that is still quitting (un.checkAppRunning; with --updated it waits a
;     moment before it kills anything). Without --delete-app-data the old uninstaller keeps %APPDATA%\JDCAD (settings,
;     autosave, his machines: AlmostCAD copies them at its first start), and deleteAppDataOnUninstall was false in the
;     JDCAD builds anyway. It also removes the old JDCAD shortcuts and the old Apps & Features entry.
;     A failure (the old one will not close, the file is gone) never stops the install: AlmostCAD is already in place.
;  3. "Open with" (0.109.0, AlmostVector joins the hub): AlmostCAD opens .pdf (AlmostPDF), .svg and .dxf (AlmostVector) too. They
;     go in the "Open with" list ONLY: electron-builder's fileAssociations would write HKCU\Software\Classes\.ext's default value
;     (APP_ASSOCIATE) and take the default program, so none of the three is ever a fileAssociations entry. .jdv alone (AlmostVector's
;     own drawing) is one, in build-installer.mjs. The keys written: Applications\AlmostCAD.exe (name, open command, SupportedTypes),
;     the class AlmostCAD.OpenWith and its value in each extension's OpenWithProgids. Keys the standalone JD Vector and JD PDF left
;     are removed only when their programs are gone from this PC (never their files). customUnInstall removes ours.
;
; The new installer's own "is the app running" step looks for AlmostCAD.exe in the AlmostCAD folder only, so a JDCAD.exe
; that is still quitting (an update started from JDCAD 0.27) is not in its way.

!macro customInit
  ReadRegStr $R0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${If} $R0 == ""
    ${StdUtils.GetFileNamePart} $R1 "$INSTDIR"
    ${If} $R1 == "jdcad"
      ${StdUtils.GetParentPath} $R2 "$INSTDIR"
      StrCpy $INSTDIR "$R2\AlmostCAD"
    ${EndIf}
  ${EndIf}
!macroend

!macro customInstall
  ${If} ${FileExists} "$LOCALAPPDATA\Programs\JDCAD\Uninstall JDCAD.exe"
  ${AndIf} "$LOCALAPPDATA\Programs\JDCAD" != "$INSTDIR"
    DetailPrint "Removing the older JDCAD (its settings stay)"
    InitPluginsDir
    CopyFiles /SILENT "$LOCALAPPDATA\Programs\JDCAD\Uninstall JDCAD.exe" "$PLUGINSDIR\old-jdcad-uninstaller.exe"
    ClearErrors
    ExecWait '"$PLUGINSDIR\old-jdcad-uninstaller.exe" /S /KEEP_APP_DATA /currentuser --updated _?=$LOCALAPPDATA\Programs\JDCAD' $R0
    ${If} ${Errors}
      ; the copy would not run (a group policy, say): try it in place, as electron-builder does
      ClearErrors
      ExecWait '"$LOCALAPPDATA\Programs\JDCAD\Uninstall JDCAD.exe" /S /KEEP_APP_DATA /currentuser --updated _?=$LOCALAPPDATA\Programs\JDCAD' $R0
    ${EndIf}
    DetailPrint "The older JDCAD's uninstaller finished (exit code $R0)"
  ${EndIf}
  ; ---- "Open with" for .pdf / .svg / .dxf (never a default write for them) and the standalone programs' stale keys
  WriteRegStr HKCU "Software\Classes\Applications\AlmostCAD.exe" "FriendlyAppName" "AlmostCAD"
  WriteRegStr HKCU "Software\Classes\Applications\AlmostCAD.exe\shell\open\command" "" '"$INSTDIR\AlmostCAD.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\AlmostCAD.exe\SupportedTypes" ".pdf" ""
  WriteRegStr HKCU "Software\Classes\Applications\AlmostCAD.exe\SupportedTypes" ".svg" ""
  WriteRegStr HKCU "Software\Classes\Applications\AlmostCAD.exe\SupportedTypes" ".dxf" ""
  WriteRegStr HKCU "Software\Classes\AlmostCAD.OpenWith" "" "Drawing (AlmostCAD)"
  WriteRegStr HKCU "Software\Classes\AlmostCAD.OpenWith\DefaultIcon" "" "$INSTDIR\AlmostCAD.exe,0"
  WriteRegStr HKCU "Software\Classes\AlmostCAD.OpenWith\shell\open\command" "" '"$INSTDIR\AlmostCAD.exe" "%1"'
  WriteRegNone HKCU "Software\Classes\.pdf\OpenWithProgids" "AlmostCAD.OpenWith"
  WriteRegNone HKCU "Software\Classes\.svg\OpenWithProgids" "AlmostCAD.OpenWith"
  WriteRegNone HKCU "Software\Classes\.dxf\OpenWithProgids" "AlmostCAD.OpenWith"
  ; what the standalone programs left, only once their programs are gone
  ${IfNot} ${FileExists} "$LOCALAPPDATA\Programs\JD Vector\JD Vector.exe"
    DeleteRegKey HKCU "Software\Classes\Applications\JD Vector.exe"
    DeleteRegValue HKCU "Software\Classes\.svg\OpenWithProgids" "JDVector.Drawing"
    DeleteRegValue HKCU "Software\Classes\.dxf\OpenWithProgids" "JDVector.Drawing"
  ${EndIf}
  ${IfNot} ${FileExists} "$LOCALAPPDATA\Programs\JD PDF\JD PDF.exe"
    DeleteRegKey HKCU "Software\Classes\Applications\JD PDF.exe"
    DeleteRegKey HKCU "Software\Classes\JDPDF.pdf"
    DeleteRegValue HKCU "Software\Classes\.pdf\OpenWithProgids" "JDPDF.pdf"
  ${EndIf}
  !insertmacro UPDATEFILEASSOC
!macroend


!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\Applications\AlmostCAD.exe"
  DeleteRegKey HKCU "Software\Classes\AlmostCAD.OpenWith"
  DeleteRegValue HKCU "Software\Classes\.pdf\OpenWithProgids" "AlmostCAD.OpenWith"
  DeleteRegValue HKCU "Software\Classes\.svg\OpenWithProgids" "AlmostCAD.OpenWith"
  DeleteRegValue HKCU "Software\Classes\.dxf\OpenWithProgids" "AlmostCAD.OpenWith"
  !insertmacro UPDATEFILEASSOC
!macroend
