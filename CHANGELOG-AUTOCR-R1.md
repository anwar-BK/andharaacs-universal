# RC11 + AutoCR R1 — perubahan kandidat

Status: Public Preview/LAB. Tidak ada perubahan pada instalasi produksi atau basis data GenieACS dari commit ini. License Center tetap internal.

## Perbaikan
| Area | Perubahan |
| --- | --- |
| Onboarding ONT | AutoCR bawaan panel. Full Installation mengaktifkan pada setup; Panel Only opt-in admin. Baseline melindungi perangkat lama dan registrasi sebelum baseline. |
| Kredensial | Username unik berdasarkan ID dan password acak 96-bit. Hanya `ConnectionRequestUsername` dan `ConnectionRequestPassword` yang ditulis pada parameter writable TR-098/TR-181. Tidak mengubah username/password ACS yang digunakan ONT untuk Inform. |
| Antrean | Satu task baru per siklus 60 detik; maksimum tiga task aktif global; lock bersama operasi detail dan monitoring. Task sendiri diidentifikasi dengan ID serta fingerprint payload, bukan trust seluruh task setParameterValues. |
| Ketahanan | State atomik privat 0600, terikat origin/mode NBI, dipertahankan saat restart; write-ahead guard untuk hasil submit ambigu. Tidak menyimpan password mentah pada state; NBI menerima nilai sebagaimana diperlukan oleh TR-069. |
| Safety | Tidak mengeksekusi saat lisensi tidak aktif, preset tidak disetujui, preset/provision lain merujuk kredensial CR, atau timer standalone terdeteksi. Uji Summon otomatis hanya jika scope CIDR eksplisit dan URL/Inform aman. HTTP 202 tidak diklaim sebagai berhasil. |
| Wizard | Opsi Summon dan CIDR manajemen ONT. Mode Panel Only tetap tanpa write sampai diaktifkan. |
| Status | Pemeriksaan preset (`/device-review.html`) memuat status AutoCR, tombol aktif/nonaktif, perhatian tentang enrollment gagal, dan jumlah perangkat dilindungi. Nonaktif tidak membatalkan task yang sudah dikirim. |
| Monitoring | Auto refresh memeriksa ulang kondisi NBI/preset/fault pada interval berikutnya, bukan terkunci permanen setelah gangguan sementara; tetap tidak mengirim task selama kondisi tidak aman. |
| Akses | Verify ulang admin dari database untuk Summon/antrian, rahasia Settings/Telegram dan detail ONT untuk admin. Token portal dibatasi API portal, tidak lagi memuat API key mentah, perubahan key membatalkan token. Detail portal/deteksi vendor memerlukan accesscode yang cocok dengan tag ONT. |
| Backup | State AutoCR ikut backup privat, dikecualikan dari distribusi/Git/Docker build dan instalasi baru. |

## Pemakaian dan kompatibilitas
- Instalasi baru: `sudo bash install.sh` sesuai panduan RC11. Pada wizard Full, AutoCR menunggu baseline dan lisensi aktif. Untuk Summon, aktifkan pilihan dan masukkan CIDR ONT manajemen yang benar. Scope ini berbeda dari jaringan klien panel.
- Panel Only: setelah lisensi aktif, masuk ke `/device-review.html`, periksa preset, lalu setujui aktivasi AutoCR. Aktivasi pertama mencatat ID perangkat yang sudah terdaftar; tidak memperbaiki massal ONT lama. State lama dipertahankan jika dinonaktifkan dan diaktifkan ulang. Task yang telah dikirim tetap mengikuti Inform.
- Jika timer standalone `andhara-autocr-v1.timer` masih terpasang, modul panel menolak berjalan. Pertahankan timer pada instalasi produksi lama; preview ini bukan updater. Untuk migrasi yang direncanakan, periksa seluruh task yang tertunda dahulu, backup state, lalu hentikan/nonaktifkan timer lama dan hapus unitnya sebelum mengaktifkan AutoCR panel. Jangan menjalankan dua worker untuk satu engine.
- Perangkat yang tidak melaporkan registrasi, tidak menyediakan parameter writable, atau hasilnya tidak dapat dikonfirmasi tidak dipaksa. Periksa status, antrean dan Inform; jangan mengulang perubahan kredensial sebelum memverifikasi kondisi perangkat.
- Klien portal eksternal perlu meminta token baru dari `/api/auth/validate-api-key` setelah upgrade. Body `/api/portal/get-device-data` dan `/api/portal/detect-vendor` sekarang memerlukan `deviceId` dan `accesscode` yang cocok, bukan device ID saja. Pengguna panel non-admin tetap dapat monitoring, namun tidak dapat membaca detail yang mencakup password ONT atau pengaturan sensitif.

## Validasi
157 tes otomatis lulus: 140 baseline RC11 + 17 baru. Tes memakai NBI/ONT simulasi, setup HTTP dan fixture serta syntax check. Tidak ada tes perangkat fisik, instalasi bersih sistemd, Express dengan seluruh dependency, atau upgrade produksi pada perubahan ini.

## Kekurangan yang masih terbuka
- Verifikasi ONT fisik baru multi-vendor, termasuk factory reset/re-register ID lama, kredensial write-only dan firmware yang tidak menyediakan metadata writable. ONT lama sengaja tidak dirotasi otomatis.
- Uji kapasitas STB 1 GB dan beban ONT bertahap; belum ada angka kapasitas resmi. MongoDB 4.4 Legacy EOL masih hanya untuk LAB.
- Uji konflik provision yang menyusun path secara dinamis, antrean yang kedaluwarsa atau berhenti/fault, dan jalur pemulihan manual setelah hasil submit ambigu. Tidak ada hapus fault otomatis.
- Perbaikan WAN/SSID TR-181 dan vendor-specific harus berbasis data ONT nyata. Uji bridge/PPPoE/static/DHCP, binding, penghapusan dan risiko jalur TR069 sesuai release checklist.
- Uji integrasi UI dan klien lama, audit role/portal menyeluruh (termasuk rate limiting dan pemulihan sesi), HTTPS, dependensi dan backup/restore. Saat ini source UI utama masih bundle, belum source frontend pra-build.
- Installer masih untuk instalasi baru; updater produksi dan migrasi state lama belum tersedia. Sistem lisensi komersial dan trial publik belum siap.

Lihat [release checklist](RELEASE-CHECKLIST.md) untuk gate produksi lengkap.
