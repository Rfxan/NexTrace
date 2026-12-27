@echo off
rem Double-click to start NexTrace. Close the window to stop it.
where py >nul 2>nul
if %errorlevel%==0 (py -3 "%~dp0start.py" %*) else (python "%~dp0start.py" %*)
pause
