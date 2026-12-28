# AndharaACS Universal V5.7 RC12.1 — Public Preview

AndharaACS adalah panel NOC untuk manajemen dan monitoring perangkat ONT melalui GenieACS/TR-069, dikembangkan oleh ANDHARA.

**Status: Release Candidate untuk LAB/pengujian, bukan rilis produksi.** Jangan gunakan untuk mengganti ACS pelanggan yang sedang berjalan. Belum dilakukan instalasi fisik di seluruh target RAM atau pengujian seluruh model ONT. Publikasi ini menyediakan source panel dan installer untuk evaluasi; mekanisme lisensi komersial tetap aktif. Integrasi License Center produksi mendukung trial 30 hari dan QRIS Duitku; transaksi hanya tersedia setelah operator mengaktifkan merchant produksi. Source pusat lisensi/alat penerbit tidak dipublikasikan.

### Upgrade RC11/RC12 yang sudah terpasang (sekali melalui terminal)

RC12 menambahkan **Port LAN · Layer 3 Huawei** di Detail perangkat. Mode dan kemampuan tulis dibaca dari parameter asli ONT. Segarkan LAN hanya membaca tabel Ethernet; perubahan mode satu port membutuhkan admin, konfirmasi, Inform terbaru, antrean target kosong dan verifikasi nilai. Pembacaan ONT lain tidak lagi ditahan oleh Task yang tidak terkait atau sudah kedaluwarsa. Task aktif pada ONT yang sama tetap dilindungi. Firmware yang belum menyediakan parameter tampil sebagai belum terbaca; Layer 2 bukan berarti kabel terputus.

Untuk instalasi RC11 yang sudah berjalan, unduh dan jalankan updater [upgrade-andharaacs-v57-rc12.1.sh](acs/tools/upgrade-andharaacs-v57-rc12.1.sh) sebagai root:

```bash
sudo bash upgrade-andharaacs-v57-rc12.1.sh
```

Updater mendeteksi service panel aktif, memvalidasi source, membuat backup dan melakukan rollback jika health check gagal. Tidak mengubah database, lisensi, MongoDB, GenieACS, router atau ONT. Hanya service panel yang direstart. Jika ada lebih dari satu panel, gunakan `--service nama.service`. Setelah selesai, Ctrl+F5 lalu buka detail ONT Huawei. Uji terlebih dahulu pada ONT lab; mengubah mode port dapat memutus koneksi perangkat pada port itu.

### Pembaruan langsung dari dashboard

Setelah pemasangan RC12.1, login admin dan klik **Pembaruan** di kiri bawah. Klik **Cek pembaruan**, lalu **Perbarui sekarang** apabila tersedia. Panel menunggu proses tanda tangan Sigstore dari workflow GitHub resmi, memeriksa hash source awal dan dependensi, membuat backup source, melakukan restart panel saja, dan rollback jika pemeriksaan kesehatan gagal. Tidak membutuhkan GitHub token / akun pada server pelanggan atau server update tersendiri.

Paket berbentuk delta source panel; mendukung ARM64 STB serta AMD64 VM, Full dan Panel Only dengan Node.js 22 dan npm resmi yang memuat modul Sigstore. Pembaruan dipasang berurutan. Perubahan dependency, engine, sistem, atau broker update tetap membutuhkan bootstrap manual. Tidak ada downgrade atau eksekusi shell dari paket. Jika listrik padam saat update, pemulihan source dari backup mungkin membutuhkan admin. Backup source disimpan di `.andhara-update` pada direktori panel. Internet HTTPS menuju GitHub dan layanan trust Sigstore diperlukan. Jangan gunakan untuk produksi sebelum uji VM/STB sungguhan.

**Publikasi developer:** ubah `acs/update-version.json` ke versi berikutnya (mis. v5.7.0-rc.12.2) dalam commit main bersama perubahan source panel. Workflow `.github/workflows/andhara-release.yml` menjalankan tes, membuat delta dari tag sebelumnya, menandatangani dan memverifikasi hasil menggunakan OIDC GitHub/Sigstore, lalu membuat GitHub Release. Rilis pertama RC12.1 berfungsi sebagai tag baseline, bukan delta untuk instalasi RC11. Jangan mengubah tag yang telah dipublikasikan. GitHub Actions perlu aktif.

### Aktivasi dari setup

Instalasi baru otomatis menggunakan License Center resmi (https://license.billing-wifi.my.id) dan mengambil kunci publik Ed25519 melalui HTTPS resmi saat aktivasi pertama, lalu menyimpannya secara tetap. Kunci Sandbox tidak digunakan pada instalasi produksi. Klik **Mulai aktivasi**, buka pilihan trial / QRIS, login atau daftar akun ANDHARA, hubungkan instalasi, lalu pilih trial gratis 30 hari atau paket yang tersedia. Pada mode produksi, pembayaran menggunakan QRIS Duitku dengan uang nyata. Wizard memeriksa aktivasi secara berkala dan membuka tombol selesai setelah lisensi bertanda tangan terverifikasi. Tidak perlu menyalin ID atau token.

Setelah setup, buka **Lisensi** dari panel untuk memperpanjang paket melalui Duitku. Pembayaran tervalidasi akan tersinkron ke panel, termasuk saat lisensi kedaluwarsa. Instalasi yang sudah mempunyai konfigurasi tidak dipaksa mengulang wizard dan state lisensi lama tidak dihapus. Instalasi baru memerlukan License Center produksi aktif. Instalasi pengujian Sandbox lama tidak dimigrasikan otomatis.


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
- Hanya jika ingin mengaktifkan otomasi kredensial **AutoCR pada Panel Only**, buka halaman **Pemeriksaan preset** (`/device-review.html`) pada alamat panel, tinjau preset/provision bila ada, lalu aktifkan AutoCR sebagai admin. Jangan mengaktifkan dua pengelola kredensial pada engine yang sama.
- AutoCR memakai NBI yang sudah dikunci oleh setup. Setiap 60 detik, maksimal satu task baru dalam antrean global terbatas; hanya dua parameter Connection Request standar pada root TR-098/TR-181 yang terbukti writable dapat diubah. Password dibuat dengan generator acak kriptografis. Tidak ada perubahan WAN, WiFi, akun ACS, interval Inform, reboot, atau provision existing.
- Pemilik task diperiksa dari ID dan fingerprint payload; task AutoCR untuk ONT lain tidak lagi otomatis memblokir Summon. Pengiriman yang hasilnya tidak pasti tidak diulang secara buta. Status ONT baru tersedia pada halaman pemeriksaan preset.
- Summon manual otomatis aktif untuk semua jaringan ONT terdaftar; wizard tidak meminta subnet. Scope khusus tetap opsional di Pengaturan. Uji otomatis hanya dilakukan untuk alamat Connection Request literal yang valid, Inform terbaru dan (pada scope semua IP) alamat yang unik. HTTP 202 adalah antrean/belum terverifikasi, bukan keberhasilan.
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
- Review preset untuk otomasi kredensial, pemeriksaan tujuan task, perlindungan WAN manajemen; operasi manual per perangkat tidak membutuhkan review tersebut.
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

Source panel memiliki 194 pengujian otomatis, termasuk simulasi NBI dan preflight installer. Pengujian internal License Center tidak termasuk pada repo publik. Lihat [RELEASE-CHECKLIST.md](RELEASE-CHECKLIST.md).

Public preview ini bukan jaminan dukungan produksi. Ketentuan distribusi komersial belum ditetapkan; dependency pihak ketiga tetap mengikuti lisensi masing-masing. Tidak terdapat database pelanggan, private key, kredensial gateway, atau state lisensi produksi dalam paket.

### Ping ONT realtime (R1)

Kolom **Ping (ms)** di daftar perangkat dan indikator **Ping ACS → TR-069** di detail ONT membaca ICMP asli dari server panel ke IP WAN layanan TR-069 (bukan WAN Internet saja). Jika parameter tersebut belum tersedia, gunakan IPv4 Connection Request URL yang unik dan diizinkan. Daftar yang terlihat diperbarui sekitar 5 detik, detail sekitar 2 detik. Tidak menggunakan Summon atau membuat task TR-069. Timeout bukan bukti ONT offline.

**FIX3:** versi pemilihan target TR-069 ini telah menampilkan nilai ping aktual pada daftar ONT di satu instalasi STB R4. Installer Full dan Panel Only memeriksa izin ICMP datagram untuk akun panel non-root dan hanya mengaktifkan GID yang diperlukan bila memungkinkan. Konfigurasi yang lebih luas tidak diubah paksa.

Untuk pemasangan baru, scope TR-069 khusus dapat ditentukan pada installer universal:

```bash
sudo bash install.sh --mode panel-only --ping-cidrs 192.168.100.0/24
```

Ganti subnet contoh dengan jaringan TR-069 milik operator. Opsi yang sama tersedia pada mode Full. Tanpa opsi tersebut, gunakan scope manajemen ACS (default semua IP ONT terdaftar, termasuk alamat routed PPPoE).

**Upgrade terbatas untuk instalasi R4 yang sudah menggunakan Ping R1 FIX2:** [upgrade-andhara-ping-r1-fix3.sh](acs/tools/upgrade-andhara-ping-r1-fix3.sh). Updater memverifikasi source FIX2, menyiapkan backup, mendeteksi scope TR-069 privat, menguji UID/GID panel dan hanya me-restart panel; bukan installer Full atau migrasi instalasi versi lain. Jalankan dengan `--panel-url` yang merupakan origin HTTP panel aktif; tambahkan `--cidrs` bila subnet tidak dapat dideteksi. Jangan memakai installer baru untuk menimpa server existing.

Lihat [catatan Ping R1](CHANGELOG-PING-R1.md) dan [hasil pengujian](TEST-RESULTS-PING-R1.txt). Installer universal yang diperbarui telah diuji dengan dry plan dan simulasi; pemasangan bersih fisik masih merupakan gate validasi LAB.

### Notification R1 — status baca ONT baru

Badge lonceng menghitung ONT baru yang belum dibaca, bukan seluruh pendaftaran hari ini. Buka lonceng untuk menandai otomatis, atau klik **Tandai semua dibaca**. Riwayat ONT dan statistik hari ini tetap utuh; status baca disimpan per admin di SQLite panel. Peringatan WAN aktif tetap tampil sampai masalahnya ditangani. Full dan Panel Only mencakup perbaikan ini; untuk R4 dengan Ping FIX3 gunakan updater di [acs/tools/upgrade-andhara-notifikasi-r1.sh](acs/tools/upgrade-andhara-notifikasi-r1.sh) (hanya restart panel, backup/rollback otomatis).

### System Control R1 — akses web WAN dan reboot

Admin dapat mengaktifkan/menonaktifkan HTTP/HTTPS WAN pada Huawei bila parameter ACL yang dikenal, nilai dan metadata writable benar-benar tersedia. Aktivasi memerlukan konfirmasi pembatasan akses oleh jaringan NOC/VLAN/ACL (panel tidak mengubah aturan router). Vendor/firmware tanpa mapping terverifikasi tetap tidak dapat ditulis; reboot TR-069 tidak bergantung vendor. Cek TCP 80/443 hanya menuju IP Connection Request yang valid dan unik dalam scope. Reboot manual per ONT, konfirmasi, cooldown 3 menit selama proses panel hidup, expiry task 25 detik dan pembatalan task 202 yang teridentifikasi; hasil tidak pasti tidak dicoba ulang. Firewall, kredensial dan rute legacy tetap dikunci.

Full Installation dan Panel Only mencakup System R1. R4 yang sudah memasang Ping FIX3 dan Notification R1 dapat memakai [upgrade-andhara-system-r1.sh](acs/tools/upgrade-andhara-system-r1.sh) dengan backup/rollback dan hanya restart panel. Pemasangan tidak mengaktifkan akses WAN atau reboot ONT secara otomatis.

### Full Access R1
Wizard tidak memerlukan CIDR; Summon dan Ping mengikuti IP manajemen ONT terdaftar, bukan input IP bebas. Kontrol admin tetap diautentikasi. Untuk RC11 System R1 yang sudah terpasang (termasuk setup yang belum selesai), gunakan [upgrade-andhara-full-akses-r1.sh](acs/tools/upgrade-andhara-full-akses-r1.sh); backup otomatis, rollback jika panel gagal start, hanya restart panel.

### Easy Install R1 — alur instalasi dan penggunaan

- Jalankan `sudo bash install.sh`: deteksi NBI lokal standar yang berhasil akan memilih Panel Only otomatis. Jika tidak terdeteksi, pilih Full pada server baru atau Panel Only untuk engine lain. `--mode full` tetap eksplisit dan ditolak bila GenieACS/MongoDB existing terdeteksi.
- Wizard memilih engine hasil deteksi. Untuk NBI lokal/Full, rincian koneksi disembunyikan dalam Pengaturan koneksi; external menampilkan input NBI. Masukkan kode setup sekali pakai, buat password admin, klik Selesai sekali. Koneksi diperiksa otomatis dan panel terbuka (login otomatis pada tab yang sama jika berhasil).
- Summon, refresh detail, konfigurasi manual yang didukung, dan reboot per ONT tidak meminta persetujuan snapshot preset. Antrean ONT lain tidak memblokir operasi manual. Operasi masih memerlukan admin dan lisensi aktif; satu operasi manual diproses pada satu waktu, task konfigurasi aktif pada ONT yang sama tidak dibangunkan secara tidak sengaja, target Connection Request diperiksa, dan task gagal tidak diulang otomatis. GenieACS existing menjalankan preset/provision miliknya seperti biasa, termasuk saat Inform akibat Connection Request. Tidak ada perubahan preset/provision saat pemasangan.
- Full Access R1 tetap menjadi default: semua jaringan ONT terdaftar yang valid, bukan input alamat bebas. Ping installer menguji socket ICMP akun non-root dan memperbaiki range overflow LXC `65534 65534` hanya jika grup tersebut juga tidak bisa membuka socket. Range valid yang dipakai akun lain tidak diperluas/ditimpa secara otomatis. Jika kernel membatasi penulisan sysctl, Ping dapat tetap memerlukan konfigurasi host.
- Nama pelanggan dapat dimuat/disimpan melalui HTTP pada jaringan admin tepercaya tanpa mandatory HTTPS dari browser; autentikasi admin database tetap berlaku. HTTPS tetap dianjurkan dan HTTP tidak boleh diekspos ke Internet. Aturan perlindungan kredensial tidak diubah. Nama lama dari sistem lain tidak diimpor otomatis.
- AutoCR Full tetap otomatis bila mesin baru dan lisensi aktif. Panel Only tidak mengubah kredensial ONT existing secara otomatis; AutoCR bersifat opsional (review khusus hanya bila ingin menyalakan otomasi kredensial). Tidak diperlukan untuk Summon.
- Aktivasi lisensi tetap mengikuti License Center. Trial dan pembayaran QRIS melalui License Center produksi tersedia setelah operator mengaktifkan layanan.
- Updater instalasi panel Full Access R1: `acs/tools/upgrade-andhara-easy-install-r1.sh`. Backup dan rollback panel; tidak merestart GenieACS atau ONT, dan tidak mengubah file lisensi, database atau konfigurasi engine.
