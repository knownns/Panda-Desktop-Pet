# Download — PANDA DESKTOP PET 1.2.0 (Windows 10/11, x64)

GitHub stores files up to 100 MB, so the 108 MB installer is split into two parts.

1. Download `PandaDesktopPet-Setup-1.2.0.exe.part0` and `PandaDesktopPet-Setup-1.2.0.exe.part1` into the same folder.
2. Open **Command Prompt** in that folder and join them:

   ```bat
   copy /b PandaDesktopPet-Setup-1.2.0.exe.part0 + PandaDesktopPet-Setup-1.2.0.exe.part1 PandaDesktopPet-Setup-1.2.0.exe
   ```

3. Optional: compare with [SHA256SUMS.txt](SHA256SUMS.txt) using `certutil -hashfile PandaDesktopPet-Setup-1.2.0.exe SHA256`.
4. Run `PandaDesktopPet-Setup-1.2.0.exe`. If SmartScreen warns (the installer is not code-signed): **More info → Run anyway**.
