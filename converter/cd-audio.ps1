# Audio CDs (converter/cd.js): reads the disc's table of contents, or one track's sound, straight from
# the drive (Windows' own CD calls, as File Converter's CDDrive does), so .cda tracks can be converted.
#   -Toc                         one line of JSON: { first, last, leadout, tracks: [{ n, lba, audio }] }
#   -Track N -OutputPath x.wav   the track as a WAV file (44.1 kHz, 16-bit, stereo); "PROGRESS n" lines
param(
  [Parameter(Mandatory = $true)][string]$Drive,
  [switch]$Toc,
  [int]$Track = 0,
  [string]$OutputPath = ''
)
$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

public static class NabbitCd {
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool DeviceIoControl(SafeFileHandle device, uint code, byte[] inBuffer, int inSize, byte[] outBuffer, int outSize, out int returned, IntPtr overlapped);

  const uint IOCTL_CDROM_READ_TOC = 0x00024000;
  const uint IOCTL_CDROM_RAW_READ = 0x0002403E;
  public const int SECTOR = 2352; // bytes of sound in one CD sector (1/75 s)

  public static SafeFileHandle Open(char drive) {
    SafeFileHandle h = CreateFile("\\\\.\\" + drive + ":", 0x80000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
    if (h.IsInvalid) throw new Exception("Couldn't open drive " + drive + ": (Windows error " + Marshal.GetLastWin32Error() + ")");
    return h;
  }

  // CDROM_TOC: length (2), first track, last track, then 100 entries of 8 bytes (control/adr, number, M S F).
  public static byte[] ReadToc(SafeFileHandle h) {
    byte[] toc = new byte[804];
    int n;
    if (!DeviceIoControl(h, IOCTL_CDROM_READ_TOC, null, 0, toc, toc.Length, out n, IntPtr.Zero))
      throw new Exception("There's no audio CD in the drive, or it isn't ready (Windows error " + Marshal.GetLastWin32Error() + ")");
    return toc;
  }
  public static int First(byte[] toc) { return toc[2]; }
  public static int Last(byte[] toc) { return toc[3]; }
  // Entry i (0 = the first track; Last - First + 1 = the lead-out).
  public static int Lba(byte[] toc, int i) { int o = 4 + i * 8; return (toc[o + 5] * 60 + toc[o + 6]) * 75 + toc[o + 7] - 150; }
  public static int Number(byte[] toc, int i) { return toc[4 + i * 8 + 2]; }
  public static bool Audio(byte[] toc, int i) { return (toc[4 + i * 8 + 1] & 0x04) == 0; } // (control, the low 4 bits: 4 = a data track)

  // count sectors from lba into buf. RAW_READ_INFO: disk offset (lba × 2048), sector count, track mode (CDDA = 2).
  public static bool Read(SafeFileHandle h, long lba, int count, byte[] buf) {
    byte[] info = new byte[16];
    BitConverter.GetBytes(lba * 2048L).CopyTo(info, 0);
    BitConverter.GetBytes(count).CopyTo(info, 8);
    BitConverter.GetBytes(2).CopyTo(info, 12);
    int n;
    return DeviceIoControl(h, IOCTL_CDROM_RAW_READ, info, 16, buf, count * SECTOR, out n, IntPtr.Zero) && n >= count * SECTOR;
  }

  public static void WaveHeader(Stream s, long dataBytes) {
    BinaryWriter w = new BinaryWriter(s);
    w.Write(new char[] { 'R', 'I', 'F', 'F' }); w.Write((uint)(36 + dataBytes));
    w.Write(new char[] { 'W', 'A', 'V', 'E', 'f', 'm', 't', ' ' }); w.Write(16u); w.Write((ushort)1); w.Write((ushort)2);
    w.Write(44100u); w.Write(44100u * 4); w.Write((ushort)4); w.Write((ushort)16);
    w.Write(new char[] { 'd', 'a', 't', 'a' }); w.Write((uint)dataBytes);
    w.Flush();
  }
}
'@

$letter = ($Drive.Trim().TrimEnd(':', '\'))[0]
$h = [NabbitCd]::Open($letter)
try {
  $toc = [NabbitCd]::ReadToc($h)
  $first = [NabbitCd]::First($toc); $last = [NabbitCd]::Last($toc)
  $count = $last - $first + 1
  if ($Toc) {
    $tracks = @()
    for ($i = 0; $i -lt $count; $i++) { $tracks += [ordered]@{ n = [NabbitCd]::Number($toc, $i); lba = [NabbitCd]::Lba($toc, $i); audio = [NabbitCd]::Audio($toc, $i) } }
    $out = [ordered]@{ first = $first; last = $last; leadout = [NabbitCd]::Lba($toc, $count); tracks = $tracks }
    Write-Output ($out | ConvertTo-Json -Compress -Depth 4)
    exit 0
  }

  $i = $Track - $first
  if ($i -lt 0 -or $i -ge $count) { throw "This CD has no track $Track." }
  if (-not [NabbitCd]::Audio($toc, $i)) { throw "Track $Track is a data track, not sound." }
  $start = [NabbitCd]::Lba($toc, $i)
  $end = [NabbitCd]::Lba($toc, $i + 1)
  # The last sound track before a data session (Enhanced CDs): the gap between sessions isn't sound.
  if ($i + 1 -lt $count -and -not [NabbitCd]::Audio($toc, $i + 1)) { $end -= 11400 }
  $sectors = $end - $start
  if ($sectors -le 0) { throw "Track $Track is empty." }

  $fs = [System.IO.File]::Create($OutputPath)
  $bad = 0
  try {
    [NabbitCd]::WaveHeader($fs, [long]$sectors * [NabbitCd]::SECTOR)
    $chunk = 20
    $buf = New-Object byte[] ($chunk * [NabbitCd]::SECTOR)
    $one = New-Object byte[] ([NabbitCd]::SECTOR)
    $done = 0
    $lastPct = -1
    while ($done -lt $sectors) {
      $n = [Math]::Min($chunk, $sectors - $done)
      $lba = $start + $done
      $ok = $false
      for ($try = 0; $try -lt 3 -and -not $ok; $try++) { $ok = [NabbitCd]::Read($h, $lba, $n, $buf) }
      if ($ok) {
        $fs.Write($buf, 0, $n * [NabbitCd]::SECTOR)
      } else {
        # A scratch: sector by sector, silence where one still can't be read.
        for ($k = 0; $k -lt $n; $k++) {
          $got = $false
          for ($try = 0; $try -lt 4 -and -not $got; $try++) { $got = [NabbitCd]::Read($h, $lba + $k, 1, $one) }
          if (-not $got) { [Array]::Clear($one, 0, $one.Length); $bad++ }
          $fs.Write($one, 0, [NabbitCd]::SECTOR)
        }
      }
      $done += $n
      $pct = [Math]::Floor(1000 * $done / $sectors) / 10
      if ($pct -ne $lastPct) { Write-Output "PROGRESS $pct"; $lastPct = $pct }
    }
  } finally { $fs.Close() }
  if ($bad -gt 0) { Write-Output "UNREADABLE $bad" }
  exit 0
} finally {
  $h.Close()
}
