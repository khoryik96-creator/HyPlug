"""Which words are Malay, for the Malay said in an English call (mixed.py):
everyday and work words written by hand for HyPlug, found with their
beginnings and endings too ("dibayar", "gajinya")."""

from __future__ import annotations

import re

# One alone shows that Malay was spoken.
_STRONG = """
abang adalah adik ahad ajak ajar akaun aku alamak ambik ambil anak angkat anjing antara apa apaapa
apabila asal asam atau awak ayah ayam baca bagaimana bagaimanakah bagaimanapun bagitahu bagitau bagus
bahagian bahasa bahawa baikbaik baju balik bandar bangun bangunan bantu banyak bapak barangkali baru
basah basuh bawa bawah bayar beberapa begini begitu belajar belakang belas beli beliau belum benci berapa
beras berat bercakap bergantung berhenti beritahu beritahukan berkahwin berkaitan berlaku bermain bersama
bersih bertugas besar betul beza biar biasa biasanya bidang bilik bimbang biru bodoh bohong boleh borang
buang buat budak bujang bukan bukit bulan bulanan bunga buruk burung cakap calon camana camne camni
campak camtu cantik caruman cepat cerai cerita ceritakan cikgu cili contoh cukai cukup cuma curi cuti
cuticuti dah dahulu dalam dapat daripada datang dekat dekatdekat demam dengan dengar depan dewasa dia
dijangka diorang disember dokumen dorang duduk duit dulu dunia elaun emel empat enam encik engkau esok
faham februari fikir gaji gambar ganas gantung garang gembira gila gini gitu goreng gosok gred guna habis
hadapan hadir haiwan halal hampir hantar hanya haram harian harus hendak hijau hingga hitam hormat hujan
hutan hutang ialah ibu ijazah ikut ingat ini insurans isnin isteri itu jadi jaga jahat jalan jangan
jangka januari jarang jarangjarang jauh jawab jawapan jawatan jelas jelaskan jika jual jualan juga jugak
jugalah jujur julai jumaat jumpa jururawat juruteknik jurutera juta kadang kadangkadang kahwin kaitan
kakak kalau kampung kamu kasi kasihan kastam kasut kau kawan kawasan kebajikan kecil kecuali kedai kejap
kejar keluar keluaran keluarga kemahiran kemalangan kemas kembali kemudian kena kenal kenapa kenyang
kepada kepala keputusan kerana kerani keras kereta kering kerja kerjakerja kerjanya kerjasama kerusi
kesian kesihatan ketika kewangan khamis kilang kita kitorang komisen komputer kongsi kononnya kontraktor
korang kosong kotor kuah kucing kunci kuning kunyit kurang kursus lagi lagipun lagu lahir laju laku laman
lambat lampu langsung lapan lapar latihan lebar lebih lelaki lemak lembut lepas letak letih libat lif
lihat lokasi luar lupa lusa maaf macam macamana mahir mahkamah mahu majikan majlis makan makcik maksimum
maksud malah malam manakah manamana manis marah masak masakan masalah masam masih masin masingmasing
masjid masuk meja melalui melayu memandu memang memohon menetap mengapa mengikut menjaga menteri menurut
merah mereka mesej mesti mesyuarat minat minggu minta mintak minum mohon muda mudah mula mungkin murah
nak nampak nampaknya namun nanti nasi niaga nipis notis ogos oktober oleh operasi orang pagi pahit pakai
pakcik paling pandai pandu panggil parti pasal pasangan pasport pasti pastu patut patutnya payah pedas
pegawai pejabat pelanggan peluang pemasaran pembekal pemohon pencen pendek pengajian pengalaman pengeluar
pengeluaran pengenalan pengurus pengurusan penting penuh penyelia perakaunan percaya percubaan perempuan
pergi perlu permohonan pernah perniagaan pertama perubatan perut petang pilih pilihan pindah pinggan
pinjam pintu pokok pukul pulak pulang puluh punya putih rabu rajin ramai ratus rawatan raya rebus remaja
rendah ribu rindu ringan risau rumah rupanya sabar sabtu sahaja sakit salinan samasama sambal sambil
sambilan sampai sangat santan sapu satu saya sayur sebab sebagai sebelah sebelas sebelum sebenarnya sebut
secara sedang sedap sedih sedikit segera sejak sejuk sekali sekarang sekejap sekiranya sekitar sekolah
selain selalu selamat selasa selatan selepas selesai seluar semakin semalam semasa sembilan sementara
semestinya sempit semua semula senang sendiri sentiasa sepanjang sepatutnya sepuluh sering serta setengah
setiap sewa siap siapa siapakah siapasiapa sibuk sihat sijil sikit silap simpan sini soalan sudah suka
sungai supaya susah syarikat tadi tahu tahun tahunan tak takda takde taknak takut takyah talian tamat
tambah tandas tanggungjawab tapak tapi tarik tarikh tawar tawaran tebal telah telefon telur tempat tempoh
temuduga tenang tengok tentang tentera tentu tepi tepung terakhir terangkan terhadap terima terlibat
termasuk tersebut teruk terus tetap tetapi tiada tibatiba tidak tidur timun timur tinggi tingkap tingkat
tipu tolak tua tudung tugas tugasan tujuh tukang tukar tulis tunggu turun tutup ubat umur undangundang
undi untuk untung urus urusan usia utara walaupun wanita warganegara
"""
# Malay, but English or a name too (air, main, Wang): counts only beside another.
_WEAK = """
ada air akan alam atas bagi baik bapa barat bas batu bayan beri bila bini bos bosan buka cara cari cik
cuba daging dan dari demi di dua eh entah hah harap harga hari hati ikan jam jap jaya je kaki kali kami
kan kasih kat kata ke kelas kira kopi kot kota kuat lain laki lama lari lima mahal main maju mak makin
malas malu mana mari masa mata naik negara ni pada panas panjang pasar pasir projek puan pula pun rasa
roti salah sama sana sayang seri shah sia situ susu taman tangan tanya tau teh teksi tiga tinggal tolong
tu wang ya yang
"""
# Towns and quarters, which the English reader writes as English words.
_PLACES = """
ampang bahru balakong bangi bangsar brickfields butterworth cheras cyberjaya damansara dengkil gombak
gudang hartamas ipoh iskandar jinjang johor kajang kedah kelantan kembangan kepong kiara kinabalu klang
kluang kuala kuantan kuching labuan langkawi lumpur melaka muar pahang pahat penang perlis petaling
pinang puchong puteri putrajaya rawang sabah sarawak segamat segambut selangor semenyih senai sentul
sepang serdang seremban setapak subang terengganu
"""

STRONG = frozenset(_STRONG.split())
WEAK = frozenset(_WEAK.split())
PLACES = frozenset(_PLACES.split())

_BEGINNINGS = "meng meny mem men me ber ter di ke se peng pem pen pe per"
BEGINNINGS = tuple(_BEGINNINGS.split())
ENDINGS = ("nya", "lah", "kah", "kan", "an")
# The root's first letter these swallow: "menulis" is from "tulis".
SWALLOWED = {"men": "t", "mem": "p", "meny": "s", "meng": "k", "pen": "t", "pem": "p", "peny": "s"}
_CHINESE = re.compile(r"[\u3400-\u9fff]")


def chinese(text: str) -> bool:
    return _CHINESE.search(text) is not None


def surely(word: str) -> bool:
    """Whether a word (as mixed.Word.key has it) is Chinese, or Malay by itself."""
    return chinese(word) or any(_malay(part) for part in word.split("'"))


def maybe(word: str) -> bool:
    """Whether it is Malay, but English or a name as well."""
    parts = [part for part in word.split("'") if part]
    return bool(parts) and all(part in WEAK for part in parts)


def _malay(word: str) -> bool:
    if word in STRONG or word in PLACES:
        return True
    if len(word) < 6:
        return False
    stems = {word, *(word.removesuffix(e) for e in ENDINGS)}
    roots = {s.removeprefix(b) for s in stems for b in BEGINNINGS}
    roots |= {first + s.removeprefix(b) for s in stems for b, first in SWALLOWED.items() if s.startswith(b)}
    return any(len(root) >= 4 and root in STRONG for root in stems | roots)
