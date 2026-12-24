# Release gate RC11 — Public Preview

Repo ini hanya source panel dan installer. License Center dan alat penerbit tetap internal; trial publik belum tersedia.
## Selesai pada source kandidat
- Profil Full Standard 2 GB dan STB ARM64 1 GB + swap, shared hardware preflight, native GenieACS STB dan MongoDB container loopback, cache/heap sesuai RAM. Legacy MongoDB 4.4.18 (EOL) hanya LAB dengan persetujuan eksplisit. 9 tes baru: profil, native unit, inisialisasi DB dua shell via mock, Docker lokal, plan, dan template. Belum diuji install pada mesin nyata.
- Root installer dengan menu Full/Panel Only; bootstrap paket sistem, runtime Node private ber-checksum, Docker/Compose resmi untuk Full, auto IP CWMP, serta validasi plan dan konflik. Enam pengujian bootstrap termasuk download simulasi; belum diuji melalui internet/apt/systemd pada VM bersih.
- Default LAN IPv4 untuk wizard dan runtime, dengan ACL klien lokal dan subnet tambahan opsional; 7 tes baru termasuk HTTP listener wizard dan validasi akses. Express runtime belum diuji karena dependency belum tersedia.
- Satu master source; satu entrypoint installer pelanggan (dua mode).
- Integrasi form STB R4 ke jalur baru RC7, capability discovery writable, alias backend VLAN/binding dan profil lintas vendor.
- Review snapshot preset, auth admin, license gate, pengaman task dan maintenance WAN.
- License Center RC6 dan ACS pairing/renewal test bersama.
- Backup panel kandidat (syntax check; belum diuji systemd nyata), tanpa raw backup DB pelanggan.

## Tambahan RC11 + AutoCR R1
- [x] Integrasi AutoCR bawaan panel, baseline permanen, state 0600/backup, lisensi, lock antrean, validasi preset, dan deteksi timer standalone.
- [x] Summon manual hanya mengabaikan task AutoCR yang terbukti milik worker pada perangkat lain; status 202 tetap belum berhasil. Admin diverifikasi lagi dari database.
- [x] Wizard memberi opsi Summon dan CIDR eksplisit; portal token dibatasi ke API portal, detail portal harus cocok dengan kode akses perangkat, pengaturan rahasia dan detail ONT dibatasi admin.
- [x] 157 tes otomatis lulus di lingkungan pengembangan (17 tes ditambahkan). Termasuk fixtures NBI, proteksi baseline, TR-098/TR-181, restart, HTTP 202, proteksi duplikasi dan policy akses.
- [ ] Uji integrasi dengan NBI GenieACS nyata dan ONT baru di LAB, termasuk parameter write-only, fault/expiry, Inform lambat, factory reset, konflik preset dinamis dan verifikasi Connection Request.
- [ ] Uji browser halaman pemeriksaan preset/wizard plus aplikasi panel dan klien portal existing. Klien portal harus validasi ulang token dan menambahkan `accesscode` pada detail/deteksi vendor; pembatasan admin perlu diuji terhadap role NOC yang direncanakan.

## Tambahan Ping R1 FIX3
- [x] Daftar ONT pada instalasi R4 pengguna menampilkan ping aktual setelah patch TR-069 dan izin ICMP. Tidak berlaku sebagai bukti seluruh model atau pengujian detail.
- [x] Sinkronisasi source, updater FIX2 → FIX3, permission provisioning Full/Panel Only (tanpa CAP_NET_RAW), scope installer opsional, 170 tes otomatis.
- [ ] Validasi detail ONT, reboot dan instalasi universal bersih pada mesin nyata; cek route, GID dan persistensi izin ICMP.

## Bukti parameter pengguna (read-only, bukan pengujian fisik)
23 sampel metadata dari 27 inventory yang diberikan, 16 kelompok model/firmware dan 18.031 entri parameter. Engine mengenali 50/50 instance WAN dan path VLAN writable 50/50. Binding dapat dibaca/diinterpretasi 34/50 instance; 16 belum memiliki binding cache yang cukup atau relasi belum pasti. 64 instance WiFi terdeteksi (semua TR-098 pada sampel). Profil F670L didasarkan pada referensi backup struktur dan simulasi, belum ada ONT F670L nyata terverifikasi. TR-181 memakai parameter standar dengan fixture simulasi, bukan data nyata pengguna. Dataset tidak diikutsertakan dan credential tidak dimasukkan.

## Belum lulus gate produksi (wajib sebelum komersial)
- [ ] Tes dari PC berbeda pada LAN/subnet yang diizinkan, firewall server, HTTPS bila diperlukan, dan pastikan WAN tidak dapat mengakses panel.
- [ ] Bersihkan dan jalankan Panel Only pada VM/STB lab dengan npm dependency lengkap; uji login, setup, UI/browser, SQLite, restart, izin role.
- [ ] Uji clean Full Standard 2 GB x86/ARM modern dan Full STB 1 GB + swap pada ARM64 modern serta Cortex-A53 Legacy LAB. Ukur RAM/SWAP/CPU, boot ulang, restart/health, OOM, throughput Inform dan UI dengan beban bertahap; pastikan port service internal hanya terjangkau lokal. Jangan menyatakan dukungan minimum resmi sebelum terbukti.
- [ ] Legacy MongoDB 4.4 EOL tidak boleh dipasarkan sebagai jalur produksi terdukung; diperlukan strategi database yang mendapat pembaruan keamanan/kompatibel CPU dan pengujian keselamatan data.
- [ ] Uji ONT fisik Huawei, FiberHome, ZTE F460/F609/F672Y/F670L dan CIOT; tiap model/firmware: PPPoE/Bridge IP dan PPP/DHCP/Static, bind, edit/delete, SSID fixed/dynamic/secure/open, pengaruh ke jalur TR069. Jangan pakai ONT pelanggan sebagai test awal.
- [ ] Uji model lain atau TR-181; implementasi WAN/SSID Add TR-181 dan parameter vendor yang belum dikenal berdasarkan perangkat nyata. Tidak ada jaminan semua ONT mendukung semua aksi TR-069.
- [ ] Uji antrean/fault dan operasi gagal parsial, backup/restore pada salinan instalasi, jalur upgrade/migrasi dari STB lama. Installer ini tidak meng-upgrade STB panel existing.
- [ ] Domain HTTPS License Center, key management/recovery, review auth/password reset dan revocation, gateway production dan rekonsiliasi; review privilege, dependency dan lisensi/hak distribusi. Belum mengaktifkan pembayaran real.
- [ ] Full source frontend pra-build, maintainability dan audit keamanan komprehensif.
- [ ] Rilis final hanya setelah validasi lapangan dan acceptance criteria benar-benar terpenuhi.
