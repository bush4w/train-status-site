' Start the resident refresh loop with a hidden window (used by Windows Task Scheduler).
' Re-launching is safe: the loop exits immediately when another instance is alive.
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = root
sh.Run "cmd /c node scripts\auto-refresh.mjs >> .cache\refresh.log 2>&1", 0, True
