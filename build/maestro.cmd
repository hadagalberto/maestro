@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "firstProject="
:next
set "candidate=%~1"
if not defined candidate goto empty
if "%candidate:~0,1%"=="-" goto advance
if exist "%candidate%\" goto launch
if not defined firstProject set "firstProject=%candidate%"
:advance
shift /1
goto next
:empty
if "%1"=="""" goto advance
if not defined firstProject goto launch
>&2 echo maestro: A pasta de projeto "%firstProject%" deve existir. Informe uma pasta existente.
exit /b 1
:launch
if not exist "%~dp0..\Maestro.exe" (
  >&2 echo maestro: Maestro.exe ausente. Reinstale o Maestro.
  exit /b 1
)
rem SHIFT leaves %%* unchanged, so Electron still receives the original flags and paths.
start "" "%~dp0..\Maestro.exe" %*
exit /b %errorlevel%
