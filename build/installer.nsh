; Integração do comando `maestro` no Windows: cria um shim que lança o app com
; argumentos e adiciona o diretório do shim ao PATH do usuário.
; Usa o plugin EnVar (domínio público) vendorizado em build/nsis-plugins/.
!addplugindir /x86-unicode "${BUILD_RESOURCES_DIR}\nsis-plugins"

!macro customInstall
  ; shim: `maestro [pasta]` → abre o app (e a pasta como projeto, se informada)
  EnVar::SetHKCU
  ${If} ${FileExists} "$INSTDIR\maestro.cmd"
    EnVar::DeleteValue "Path" "$INSTDIR"
    Pop $0
    Delete "$INSTDIR\maestro.cmd"
  ${EndIf}
  ; O Windows procura .exe antes de .cmd em cada entrada do PATH.
  SetOutPath "$INSTDIR\bin"
  File "${BUILD_RESOURCES_DIR}\maestro.cmd"
  SetOutPath "$INSTDIR"
  EnVar::AddValue "Path" "$INSTDIR\bin"
  Pop $0
!macroend

!macro customUnInstall
  Delete "$INSTDIR\bin\maestro.cmd"
  RMDir "$INSTDIR\bin"
  EnVar::SetHKCU
  EnVar::DeleteValue "Path" "$INSTDIR\bin"
  Pop $0
!macroend
