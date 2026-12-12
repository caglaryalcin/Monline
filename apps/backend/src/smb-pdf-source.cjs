const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { command, validateSmbConfig } = require("./smb-export.cjs");

const maxPdfSize = 20 * 1024 * 1024;
const validPdfName = (name) =>
  /\.pdf$/i.test(name) && !/[\\/:*?"<>|;\x00-\x1f]/.test(name);

const windowsReader = String.raw`
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$data = [Console]::In.ReadToEnd() | ConvertFrom-Json
$stage = 'connect'
try {
  $secret = ConvertTo-SecureString -String $data.password -AsPlainText -Force
  $name = if ($data.domain) { $data.domain + '\' + $data.username } else { $data.username }
  $credential = [System.Management.Automation.PSCredential]::new($name, $secret)
  $root = '\\' + $data.host + '\' + $data.share
  New-PSDrive -Name MonlineImport -PSProvider FileSystem -Root $root -Credential $credential -Scope Script | Out-Null
  $stage = 'folder'
  $base = 'MonlineImport:\'
  if ($data.folder) { $base = Join-Path $base ($data.folder.Replace('/', '\')) }
  if ($data.file) {
    $item = Get-Item -LiteralPath (Join-Path $base $data.file)
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -ne $data.size -or [string]$item.LastWriteTimeUtc.Ticks -ne $data.modified) { throw 'PDF changed' }
    Copy-Item -LiteralPath $item.PSPath -Destination $data.destination
  } else {
    $files = @(Get-ChildItem -LiteralPath $base -File | Where-Object { $_.Extension -eq '.pdf' -and !($_.Attributes -band [IO.FileAttributes]::ReparsePoint) } | ForEach-Object { @{ name = $_.Name; size = $_.Length; modified = [string]$_.LastWriteTimeUtc.Ticks } })
    ConvertTo-Json -InputObject $files -Compress
  }
} catch {
  $exception = $_.Exception
  while ($exception.InnerException) { $exception = $exception.InnerException }
  $details = @{ stage = $stage; native = ($exception.HResult -band 65535) } | ConvertTo-Json -Compress
  [Console]::Error.WriteLine('MONLINE_SMB_ERROR:' + $details)
  exit 2
} finally { Remove-PSDrive -Name MonlineImport -ErrorAction SilentlyContinue }
`;

async function withSmbPdfs(value, visit) {
  const config = validateSmbConfig(value);
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "monline-pdf-"));
  const destination = path.join(temporary, "invoice.pdf");
  try {
    let files, download;
    if (process.platform === "win32") {
      const modules = path.join(
        process.env.SystemRoot || "C:\\Windows",
        "System32",
        "WindowsPowerShell",
        "v1.0",
      );
      const run = (extra = {}) =>
        command(
          path.join(modules, "powershell.exe"),
          ["-NoProfile", "-NonInteractive", "-Command", windowsReader],
          {
            maxBuffer: 8 * 1024 * 1024,
            env: {
              ...process.env,
              PSModulePath: path.join(modules, "Modules"),
            },
          },
          JSON.stringify({ ...config, ...extra }),
        );
      files = JSON.parse(await run());
      download = (file) => run({ ...file, file: file.name, destination });
    } else {
      const credentials = path.join(temporary, "credentials");
      await fs.writeFile(
        credentials,
        `username = ${config.username}\npassword = ${config.password}\ndomain = ${config.domain}\n`,
        { mode: 0o600 },
      );
      const args = [
        `//${config.host}/${config.share}`,
        "-A",
        credentials,
        "-p",
        "445",
        "--option=client min protocol=SMB2",
        "--client-protection=sign",
        "--use-kerberos=off",
        "-t",
        "30",
        "-d",
        "0",
      ];
      if (config.folder) args.push("-D", config.folder);
      const run = async (instruction) => {
        const output = await command(
          "smbclient",
          [...args, "-c", instruction],
          { cwd: temporary, maxBuffer: 8 * 1024 * 1024 },
        );
        if (/NT_STATUS_[A-Z_]+/.test(output))
          throw new Error("spreadsheet_schedule_smb_failed");
        return output;
      };
      files = (await run("ls")).split(/\r?\n/).flatMap((line) => {
        const match = /^\s{2}(.+?)\s{2,}([A-Z]*)\s+(\d+)\s{2,}(.+?)\s*$/.exec(
          line,
        );
        return match && !match[2].includes("D") && validPdfName(match[1])
          ? [{ name: match[1], size: Number(match[3]), modified: match[4] }]
          : [];
      });
      download = (file) => run(`get "${file.name}" "invoice.pdf"`);
    }

    await visit(
      files.filter(
        ({ name, size }) => validPdfName(name) && Number.isSafeInteger(size),
      ),
      async (file, handle) => {
        if (!validPdfName(file.name) || file.size > maxPdfSize || file.size < 0)
          throw new Error("utility_import_invalid_pdf");
        try {
          await download(file);
          if ((await fs.stat(destination)).size !== file.size)
            throw new Error("utility_import_file_changed");
          return await handle(destination, temporary);
        } finally {
          await fs.rm(destination, { force: true });
        }
      },
    );
  } finally {
    const resolved = path.resolve(temporary);
    if (
      path.dirname(resolved) === path.resolve(os.tmpdir()) &&
      path.basename(resolved).startsWith("monline-pdf-")
    )
      await fs.rm(resolved, { recursive: true, force: true });
  }
}

module.exports = { maxPdfSize, withSmbPdfs };
