# AndharaACS Universal V5.7 RC11 — Public Preview

AndharaACS adalah panel NOC untuk manajemen dan monitoring perangkat ONT melalui GenieACS/TR-069, dikembangkan oleh ANDHARA.

**Status: Release Candidate untuk LAB/pengujian, bukan rilis produksi.** Jangan gunakan untuk mengganti ACS pelanggan yang sedang berjalan. Belum dilakukan instalasi fisik di seluruh target RAM atau pengujian seluruh model ONT. Publikasi ini menyediakan source panel dan installer untuk evaluasi; mekanisme lisensi komersial tetap aktif. Infrastruktur License Center produksi dan aktivasi trial publik terpusat belum tersedia. Hubungi operator ANDHARA untuk aktivasi evaluasi. Source pusat lisensi/alat penerbit tidak dipublikasikan.

[Lihat screenshot AndharaACS](#preview-andharaacs) · [Panduan instalasi](#instalasi)

## Instalasi

Gunakan server/VM Linux Debian, Ubuntu, atau Armbian 64-bit yang kompatibel, systemd, akses root dan internet.

### Cara 1 — Instalasi melalui Git Clone (disarankan)

Jika Git belum terpasang, jalankan:

```bash
sudo apt update
sudo apt install -y git
```

Clone repository dan jalankan installer:

```bash
git clone https://github.com/anwar-BK/andharaacs-universal.git
cd andharaacs-universal
sudo bash install.sh
```

### Cara 2 — Instalasi melalui ZIP

Download ZIP source melalui tombol **Code → Download ZIP**, ekstrak seluruh folder, masuk ke folder yang berisi `install.sh`, lalu jalankan:

```bash
sudo bash install.sh
```

### Pilihan mode instalasi

Kedua cara di atas membuka menu yang sama:

- **1. Full Installation**: installer memasang dependency, Node.js, GenieACS, MongoDB, dan panel otomatis. Profil dipilih menurut CPU/RAM. AutoCR diaktifkan untuk ONT baru setelah baseline dan lisensi aktif.
- **2. Panel Only**: installer hanya memasang dependency panel; GenieACS existing tidak diubah saat setup. AutoCR nonaktif sampai admin mengizinkan secara eksplisit.
- **0. Batal**.

Jika ingin melewati menu, pilih mode langsung dari folder repository:

```bash
# Full Installation, profil RAM dipilih otomatis
sudo bash install.sh --mode full

# Panel Only, gunakan GenieACS yang sudah ada
sudo bash install.sh --mode panel-only
```

Jalankan hanya salah satu mode. Installer ini untuk instalasi baru, bukan updater instalasi lama.

Setelah instalasi berhasil, buka `http://IP_SERVER:2997/setup`, masukkan kode setup, dan konfigurasi akun admin serta NBI. Akses panel dibatasi ke LAN IPv4 yang diizinkan. Jangan expose panel HTTP, NBI, FS, MongoDB atau CWMP ke internet tanpa proteksi yang sesuai.

## AutoCR — onboarding ONT baru (RC11 + AutoCR R1)

- Pada **Full Installation**, AutoCR terpasang bersama panel dan mulai mendeteksi perangkat baru setelah setup. Baseline mencakup semua ID ONT yang sudah terdaftar sebelum aktivasi. Pengiriman task hanya berlangsung dengan lisensi aktif.
- Pada **Panel Only**, buka halaman **Pemeriksaan preset** (`/device-review.html`) pada alamat panel, tinjau preset/provision bila ada, lalu aktifkan AutoCR sebagai admin. Jangan mengaktifkan dua pengelola kredensial pada engine yang sama.
- AutoCR memakai NBI yang sudah dikunci oleh setup. Setiap 60 detik, maksimal satu task baru dalam antrean global terbatas; hanya dua parameter Connection Request standar pada root TR-098/TR-181 yang terbukti writable dapat diubah. Password dibuat dengan generator acak kriptografis. Tidak ada perubahan WAN, WiFi, akun ACS, interval Inform, reboot, atau provision existing.
- Pemilik task diperiksa dari ID dan fingerprint payload; task AutoCR untuk ONT lain tidak lagi otomatis memblokir Summon. Pengiriman yang hasilnya tidak pasti tidak diulang secara buta. Status ONT baru tersedia pada halaman pemeriksaan preset.
- Untuk Summon yang langsung siap, pilih **Aktifkan Summon manual** pada wizard dan isi subnet manajemen ONT yang benar. Uji otomatis hanya dilakukan untuk URL Connection Request literal yang lolos pengaman subnet dan Inform terbaru. HTTP 202 adalah antrean/belum terverifikasi, bukan keberhasilan.
- Pengelola panel berhenti apabila timer standalone AutoCR V1 terdeteksi atau preset/provision lain merujuk kredensial Connection Request. Jangan menghapus timer produksi hanya untuk mencoba preview ini. Penggantian timer perlu memastikan tidak ada task kredensial yang masih menunggu.

Dokumentasi perubahan dan batasan: [CHANGELOG-AUTOCR-R1.md](CHANGELOG-AUTOCR-R1.md).

## Target spesifikasi

| Profil | Target minimum | Catatan |
| --- | --- | --- |
| STB ARM64 | 1 GB + swap aktif sekitar 512 MiB | GenieACS native dan MongoDB container lokal |
| Standard AMD64/ARM64 | 2 GB | CPU kompatibel MongoDB modern; Docker lokal versi 28+ |
| Panel Only | 1 GB (target) | GenieACS existing |

STB ARMv8.0 lama (misalnya Cortex-A53) menggunakan MongoDB 4.4.18 Legacy **hanya LAB lokal**, karena versi ini tidak lagi mendapat pembaruan keamanan. Membutuhkan persetujuan eksplisit, tidak layak dianggap sebagai jalur produksi. Target RAM bukan hasil uji kapasitas jumlah ONT.

Panduan lengkap: [PANDUAN-INSTALASI-ANDHARAACS-V57-RC11.txt](PANDUAN-INSTALASI-ANDHARAACS-V57-RC11.txt).

## Fitur kandidat
- Dashboard monitoring ONT serta informasi detail perangkat.
- XSFG XSF609 (OUI 001141): RX Power signed dBm dibaca langsung dari cache parameter GPON yang telah dipastikan pada satu ONT. Mapping TX dan suhu mentah belum terverifikasi; tidak menambah task refresh otomatis untuk model ini.
- Discovery parameter aktual dan dukungan beberapa profil Huawei, FiberHome, ZTE serta vendor lain.
- Pengaturan WAN PPPoE, DHCP, IP Static, Bridge, VLAN/binding dan SSID sesuai parameter writable yang tersedia.
- Review preset, pemeriksaan tujuan task, perlindungan WAN manajemen.
- Setup Wizard, Full/Panel Only, akses LAN, client lisensi.

Tidak semua ONT mendukung seluruh operasi. Uji ONT LAB terlebih dahulu; perubahan WAN/SSID dapat memutus Internet/WiFi sementara.

## Preview AndharaACS

Tampilan asli instalasi AndharaACS pada STB (tema Aurora Teal, build Detail R4). Data pelanggan, IP, identitas perangkat dan latar lokasi jaringan disamarkan untuk publikasi. Tampilan dan ketersediaan fitur dapat berbeda menurut build, model ONT, serta firmware.

### Dashboard monitoring

![Dashboard monitoring AndharaACS](docs/screenshots/01-dashboard.webp)

### Daftar perangkat ONT

![Daftar perangkat ONT dan monitoring RX power](docs/screenshots/02-perangkat-ont.webp)

### Pemetaan jaringan fiber

![Antarmuka pemetaan OLT, ODC, ODP, ONT dan jalur fiber dengan latar lokasi disamarkan](docs/screenshots/03-pemetaan.webp)

### Detail ONT dan perangkat terhubung

![Detail ONT, RX power, suhu, Inform terakhir dan daftar perangkat aktif](docs/screenshots/04-perangkat-terhubung.webp)

### Manajemen koneksi WAN

![Daftar koneksi WAN IP dan WAN PPP](docs/screenshots/05-koneksi-wan.webp)

### Tambah WAN

Pilihan PPPoE, IP Static, DHCP, Bridge serta VLAN dan port binding pada perangkat yang mendukung.

<p align="center">
  <img src="docs/screenshots/06-jenis-wan.webp" width="360" alt="Pilihan jenis WAN">
  <img src="docs/screenshots/07-form-tambah-wan.webp" width="360" alt="Form tambah WAN dengan VLAN dan port binding">
</p>

## Pengujian developer

```bash
bash verify.sh
```

Source panel memiliki 157 pengujian otomatis, termasuk simulasi NBI dan preflight installer. Pengujian internal License Center tidak termasuk pada repo publik. Lihat [RELEASE-CHECKLIST.md](RELEASE-CHECKLIST.md).

Public preview ini bukan jaminan dukungan produksi. Ketentuan distribusi komersial belum ditetapkan; dependency pihak ketiga tetap mengikuti lisensi masing-masing. Tidak terdapat database pelanggan, private key, kredensial gateway, atau state lisensi produksi dalam paket.

### Ping ONT realtime (R1)

Kolom **Ping (ms)** di daftar perangkat dan indikator **Ping ACS → ONT** di detail ONT membaca ICMP asli dari server panel ke IP WAN layanan TR-069 (bukan WAN Internet saja). Jika parameter tersebut belum tersedia, gunakan IPv4 Connection Request URL yang unik dan diizinkan. Daftar yang terlihat diperbarui sekitar 5 detik, detail sekitar 2 detik. Tidak menggunakan Summon atau membuat task TR-069. Timeout bukan bukti ONT offline.

Set `ACS_PING_CIDRS` pada konfigurasi environment panel jika subnet manajemen ONT berbeda dari subnet yang sudah diizinkan ACS; alamat publik tidak otomatis dipantau. Lihat [catatan Ping R1](CHANGELOG-PING-R1.md) untuk batasan, keamanan dan pengujian.
