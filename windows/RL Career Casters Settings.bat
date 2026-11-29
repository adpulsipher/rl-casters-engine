@echo off
rem RL Career Casters Settings: the language, the voice each caster uses, the crowd, voice packs
if exist "%~dp0RL Career Casters Settings.exe" (start "" "%~dp0RL Career Casters Settings.exe") else (start "" /min "%~dp0RL Career Casters.exe" --settings)
