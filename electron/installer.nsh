!macro customUnInit
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "--delete-app-data" $R1
  ${IfNot} ${Errors}
    MessageBox MB_ICONSTOP "La rimozione automatica dei dati non è supportata. Disinstalla l'app normalmente per salvare prima una copia."
    SetErrorLevel 1
    Quit
  ${EndIf}
  ${IfNot} ${isUpdated}
    ${IfNot} ${Silent}
      pmsCheckRunning:
      !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
      ${If} $R0 == 0
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Chiudi PMS OCIMA normalmente per salvare tutti i dati, poi scegli Riprova." IDRETRY pmsCheckRunning
        SetErrorLevel 1
        Quit
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    ${If} ${Silent}
      SetErrorLevel 1
      Abort
    ${EndIf}
    ClearErrors
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --prepare-uninstall' $R0
    ${If} ${Errors}
    ${OrIf} $R0 != 0
      SetErrorLevel 1
      Abort
    ${EndIf}
  ${EndIf}
!macroend
