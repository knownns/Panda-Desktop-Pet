'use strict';

/**
 * electron-builder afterPack hook.
 * Embeds the panda icon and Windows version information into the executable
 * with resedit (pure JavaScript), so Windows builds can be produced on any OS
 * without Wine.
 */
const fs = require('fs');
const path = require('path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const ResEdit = await import('resedit');
  const PELibrary = await import('pe-library');
  const { productFilename } = context.packager.appInfo;
  const exeName = `${context.packager.platformSpecificBuildOptions.executableName || context.packager.config.executableName || productFilename}.exe`;
  const exePath = path.join(context.appOutDir, exeName);
  if (!fs.existsSync(exePath)) throw new Error(`afterPack: executable not found: ${exePath}`);

  const version = context.packager.appInfo.version;
  const [maj, min, pat] = version.split('.').map((n) => parseInt(n, 10) || 0);

  const exe = PELibrary.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = PELibrary.NtExecutableResource.from(exe);

  // Icon
  const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon.ico')));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const groupId = groups.length ? groups[0].id : 1;
  const lang = groups.length ? groups[0].lang : 1033;
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries, groupId, lang, iconFile.icons.map((i) => i.data)
  );

  // Version info
  const infos = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const vi = infos[0] || ResEdit.Resource.VersionInfo.createEmpty();
  vi.setFileVersion(maj, min, pat, 0, 1033);
  vi.setProductVersion(maj, min, pat, 0, 1033);
  vi.setStringValues({ lang: 1033, codepage: 1200 }, {
    CompanyName: 'knownns',
    FileDescription: 'PANDA DESKTOP PET',
    ProductName: 'PANDA DESKTOP PET',
    InternalName: 'PandaDesktopPet',
    OriginalFilename: exeName,
    LegalCopyright: 'Copyright © 2026 knownns',
    FileVersion: version,
    ProductVersion: version
  });
  vi.outputToResourceEntries(res.entries);

  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
  console.log(`  • afterPack: embedded icon and version ${version} into ${exeName}`);
};
