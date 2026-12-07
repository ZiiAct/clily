const dns = require('dns');
require('dotenv').config();

dns.setDefaultResultOrder('ipv4first');

const { db } = require('../config/firebase');
const {
  fetchBugGuideInsects,
  mapBugGuideRecordToSpeciesPayload,
} = require('../services/bugGuideService');
const {
  slugifySpeciesId,
  validateAndBuildSpeciesDoc,
} = require('../services/speciesService');

const TARGET_ORDERS = ['Lepidoptera', 'Hymenoptera'];
const MAX_TOTAL_SPECIES = 15;
const MAX_BUGGUIDE_EXTRA_PER_ORDER = 2;

const CURATED_SPECIES = [
  {
    scientificName: 'Danaus plexippus',
    commonName: 'Kupu-kupu Monarch',
    englishName: 'The Monarch',
    orderName: 'Lepidoptera',
    familyName: 'Nymphalidae',
    genusName: 'Danaus',
    characteristics:
      'Sayap jingga terang dengan urat hitam tegas dan tepian hitam berbintik putih. Terkenal dengan kemampuan migrasi jarak jauh antar generasi.',
    habitat: 'Padang rumput terbuka, tepi hutan, kebun bunga, dan area dengan tanaman milkweed (Asclepias).',
    ecologicalRole: 'Penyerbuk tumbuhan berbunga liar dan indikator kesehatan ekosistem padang rumput.',
    iucnStatus: 'VU',
    populationTrend: 'Menurun',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Danaus genutia',
    commonName: 'Kupu-kupu Harimau Bergaris',
    englishName: 'Common Tiger',
    orderName: 'Lepidoptera',
    familyName: 'Nymphalidae',
    genusName: 'Danaus',
    characteristics:
      'Sayap berwarna jingga kecokelatan dengan garis-garis hitam tebal serta pita putih pada ujung sayap depan.',
    habitat: 'Kebun, semak belukar, tepi hutan dataran rendah, dan kawasan pesisir tropis Asia.',
    ecologicalRole: 'Penyerbuk aktif bunga semak tropis dan bagian dari rantai makanan serangga.',
    iucnStatus: 'LC',
    populationTrend: 'Stabil',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Danaus chrysippus',
    commonName: 'Kupu-kupu Harimau Polos',
    englishName: 'Plain Tiger',
    orderName: 'Lepidoptera',
    familyName: 'Nymphalidae',
    genusName: 'Danaus',
    characteristics:
      'Sayap jingga polos tanpa garis urat hitam tebal, dengan ujung sayap hitam berbercak putih; ulatnya menyerap racun tanaman biduri sebagai pertahanan.',
    habitat: 'Lahan terbuka, savana, tepi jalan, kebun, dan daerah kering hingga semi-lembap.',
    ecologicalRole: 'Penyerbuk tumbuhan berbunga dan model mimikri Batesian bagi spesies kupu-kupu lain.',
    iucnStatus: 'LC',
    populationTrend: 'Stabil',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Elymnias hypermnestra',
    commonName: 'Kupu-kupu Common Palmfly',
    englishName: 'Common Palmfly',
    orderName: 'Lepidoptera',
    familyName: 'Nymphalidae',
    genusName: 'Elymnias',
    characteristics:
      'Bagian bawah sayap cokelat bercorak seperti daun kering untuk kamuflase, sedangkan jantan memiliki semburat biru keunguan di sisi atas.',
    habitat: 'Perkebunan kelapa, hutan palem, taman teduh, dan pekarangan tropis.',
    ecologicalRole: 'Penyerbuk sekunder dan konsumen alami daun palem pada fase larva.',
    iucnStatus: 'LC',
    populationTrend: 'Stabil',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Papilio memnon',
    commonName: 'Kupu-kupu Raja Ekor Layang',
    englishName: 'Great Mormon',
    orderName: 'Lepidoptera',
    familyName: 'Papilionidae',
    genusName: 'Papilio',
    characteristics:
      'Kupu-kupu berukuran besar dengan bentang sayap hingga 15 cm; jantan berwarna hitam kebiruan sedangkan betina bersifat polimorfik.',
    habitat: 'Hutan hujan tropis, tepi hutan, dan kebun jeruk dataran rendah hingga perbukitan.',
    ecologicalRole: 'Penyerbuk penting bagi tumbuhan berbunga besar di kanopi bawah hutan.',
    iucnStatus: 'LC',
    populationTrend: 'Stabil',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Vanessa cardui',
    commonName: 'Kupu-kupu Painted Lady',
    englishName: 'Painted Lady',
    orderName: 'Lepidoptera',
    familyName: 'Nymphalidae',
    genusName: 'Vanessa',
    characteristics:
      'Sayap berwarna jingga-cokelat dengan pola bercak hitam dan putih yang kontras serta bintik mata kecil di sisi bawah sayap belakang.',
    habitat: 'Padang rumput, taman kota, ladang pertanian, dan perbukitan terbuka.',
    ecologicalRole: 'Penyerbuk kosmopolitan dengan daya jelajah migrasi tinggi antar wilayah.',
    iucnStatus: 'LC',
    populationTrend: 'Stabil',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Hypolimnas bolina',
    commonName: 'Kupu-kupu Bulan Biru',
    englishName: 'Great Eggfly',
    orderName: 'Lepidoptera',
    familyName: 'Nymphalidae',
    genusName: 'Hypolimnas',
    characteristics:
      'Jantan memiliki sayap hitam pekat dengan empat bercak putih besar bertepi biru berkilau; betina memiliki variasi warna cokelat hingga jingga.',
    habitat: 'Hutan sekunder, taman, tepi sungai, dan kawasan semak tropis.',
    ecologicalRole: 'Penyerbuk bunga liar dan indikator keanekaragaman serangga hutan sekunder.',
    iucnStatus: 'LC',
    populationTrend: 'Stabil',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Apis cerana',
    commonName: 'Lebah Madu Timur',
    englishName: 'Eastern Honey Bee',
    orderName: 'Hymenoptera',
    familyName: 'Apidae',
    genusName: 'Apis',
    characteristics:
      'Lebah sosial berukuran sedang dengan belang kuning-hitam pada abdomen, hidup berkoloni di rongga pohon atau sarang alami.',
    habitat: 'Hutan tropis, perkebunan, lahan pertanian, dan pekarangan berbunga di Asia.',
    ecologicalRole: 'Penyerbuk utama tanaman pertanian, buah-buahan, dan flora hutan asli Asia.',
    iucnStatus: 'LC',
    populationTrend: 'Stabil',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Apis mellifera',
    commonName: 'Lebah Madu Barat',
    englishName: 'Western Honey Bee',
    orderName: 'Hymenoptera',
    familyName: 'Apidae',
    genusName: 'Apis',
    characteristics:
      'Lebah madu sosial berbulu halus dengan warna keemasan hingga cokelat kehitaman dan keranjang serbuk sari pada tungkai belakang.',
    habitat: 'Padang bunga, kebun buah, lahan pertanian, dan hutan terbuka.',
    ecologicalRole: 'Penyerbuk kunci bagi tanaman pangan global dan penghasil madu serta lilin lebah.',
    iucnStatus: 'DD',
    populationTrend: 'Menurun',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Apis dorsata',
    commonName: 'Lebah Madu Hutan Raksasa',
    englishName: 'Giant Honey Bee',
    orderName: 'Hymenoptera',
    familyName: 'Apidae',
    genusName: 'Apis',
    characteristics:
      'Lebah madu berukuran besar (17–20 mm) yang membangun sarang sisiran tunggal terbuka pada dahan pohon tinggi atau tebing.',
    habitat: 'Hutan hujan tropis dataran rendah hingga pegunungan di Asia Selatan dan Asia Tenggara.',
    ecologicalRole: 'Penyerbuk jarak jauh bagi pohon hutan kanopi tinggi yang krusial bagi regenerasi hutan.',
    iucnStatus: 'NT',
    populationTrend: 'Menurun',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Xylocopa latipes',
    commonName: 'Kumbang Kayu Tropis',
    englishName: 'Tropical Carpenter Bee',
    orderName: 'Hymenoptera',
    familyName: 'Apidae',
    genusName: 'Xylocopa',
    characteristics:
      'Lebah soliter bertubuh besar dan kekar berwarna hitam mengilap dengan sayap biru-hijau metalik.',
    habitat: 'Hutan tropis, kebun, dan area yang memiliki kayu lapuk untuk membuat liang sarang.',
    ecologicalRole: 'Penyerbuk spesialis (buzz pollinator) bagi bunga berukuran besar seperti markisa dan terung.',
    iucnStatus: 'LC',
    populationTrend: 'Stabil',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Bombus terrestris',
    commonName: 'Lebah Dengung Berekor Kuning',
    englishName: 'Buff-tailed Bumblebee',
    orderName: 'Hymenoptera',
    familyName: 'Apidae',
    genusName: 'Bombus',
    characteristics:
      'Tubuh gempal berbulu lebat berwarna hitam dengan dua pita kuning cerah dan ujung abdomen putih kekuningan.',
    habitat: 'Padang rumput berbunga, kebun, tepi hutan, dan lahan pertanian dataran tinggi.',
    ecologicalRole: 'Penyerbuk efisien pada suhu sejuk dan penyerbuk getar penting bagi tanaman budidaya.',
    iucnStatus: 'LC',
    populationTrend: 'Stabil',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Attacus atlas',
    commonName: 'Ngengat Gajah (Atlas Moth)',
    englishName: 'Atlas Moth',
    orderName: 'Lepidoptera',
    familyName: 'Saturniidae',
    genusName: 'Attacus',
    characteristics:
      'Salah satu ngengat terbesar di dunia dengan bentang sayap hingga 25 cm dan corak segitiga transparan pada keempat sayapnya.',
    habitat: 'Hutan hujan tropis dan subtropis Asia Tenggara, kebun buah, serta tepi hutan lembap.',
    ecologicalRole: 'Indikator kesehatan hutan tropis dan bagian penting rantai makanan satwa nokturnal.',
    iucnStatus: 'LC',
    populationTrend: 'Stabil',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Actias selene',
    commonName: 'Ngengat Bulan India',
    englishName: 'Indian Moon Moth',
    orderName: 'Lepidoptera',
    familyName: 'Saturniidae',
    genusName: 'Actias',
    characteristics:
      'Ngengat besar berwarna hijau pucat kebiruan dengan ekor panjang di sayap belakang dan bintik mata di tengah tiap sayap.',
    habitat: 'Hutan tropis, perbukitan berhutan, dan kawasan perkebunan Asia Selatan hingga Asia Tenggara.',
    ecologicalRole: 'Komponen keanekaragaman serangga nokturnal dan mangsa alami burung malam serta kelelawar.',
    iucnStatus: 'LC',
    populationTrend: 'Stabil',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Delias belisama',
    commonName: 'Kupu-kupu Jezebel Jawa',
    englishName: 'Belisama Jezebel',
    orderName: 'Lepidoptera',
    familyName: 'Pieridae',
    genusName: 'Delias',
    characteristics:
      'Sayap atas putih kekuningan bertepi hitam, sedangkan sisi bawah sayap belakang berwarna kuning cerah dengan bercak merah di pangkal.',
    habitat: 'Hutan pegunungan, taman berbunga, dan kebun tropis di Jawa, Bali, dan Sumatra.',
    ecologicalRole: 'Penyerbuk tumbuhan berbunga di kanopi menengah hingga tajuk hutan.',
    iucnStatus: 'LC',
    populationTrend: 'Stabil',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Jamides celeno',
    commonName: 'Kupu-kupu Biru Cerulean',
    englishName: 'Common Cerulean',
    orderName: 'Lepidoptera',
    familyName: 'Lycaenidae',
    genusName: 'Jamides',
    characteristics:
      'Kupu-kupu kecil bersayap biru pucat keputihan dengan garis-garis putih tipis dan ekor halus di sisi bawah sayap belakang.',
    habitat: 'Tepi hutan, padang semak, kebun, dan area terbuka tropis Asia.',
    ecologicalRole: 'Penyerbuk bunga kecil dan memiliki hubungan simbiosis dengan semut pada fase larva.',
    iucnStatus: 'LC',
    populationTrend: 'Stabil',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Daphnis nerii',
    commonName: 'Ngengat Elang Oleander',
    englishName: 'Oleander Hawk-moth',
    orderName: 'Lepidoptera',
    familyName: 'Sphingidae',
    genusName: 'Daphnis',
    characteristics:
      'Ngengat bertubuh aerodinamis dengan pola kamuflase hijau zaitun, merah muda, dan putih yang terbang cepat saat senja.',
    habitat: 'Taman, kebun tanaman hias (oleander/kamboja), dan hutan sekunder tropis.',
    ecologicalRole: 'Penyerbuk efisien bunga berbentuk tabung panjang yang mekar di malam hari.',
    iucnStatus: 'LC',
    populationTrend: 'Stabil',
    referenceImageUrl: null,
  },
  {
    scientificName: 'Erebus macrops',
    commonName: 'Ngengat Mata Burung Hantu',
    englishName: 'Common Owl-moth',
    orderName: 'Lepidoptera',
    familyName: 'Noctuidae',
    genusName: 'Erebus',
    characteristics:
      'Ngengat besar berwarna cokelat gelap dengan corak mata besar mencolok di sayap depan untuk menakuti predator.',
    habitat: 'Hutan hujan tropis, gua dangkal, dan semak teduh di Asia dan Afrika.',
    ecologicalRole: 'Pengonsumsi sari buah jatuh dan indikator tutupan vegetasi lembap.',
    iucnStatus: 'LC',
    populationTrend: 'Stabil',
    referenceImageUrl: null,
  },
];

async function collectSeedRecords() {
  const recordsById = new Map();

  for (const item of CURATED_SPECIES) {
    const id = slugifySpeciesId(item.scientificName);
    recordsById.set(id, { ...item, speciesId: id, bugGuideId: null, sourceUrl: null });
  }

  let bugGuideEnrichedCount = 0;
  let bugGuideAddedCount = 0;

  for (const orderName of TARGET_ORDERS) {
    const apiItems = await fetchBugGuideInsects({ Order: orderName }, { timeout: 6000 });
    if (apiItems.length === 0) continue;

    let addedForOrder = 0;
    for (const raw of apiItems) {
      const mapped = mapBugGuideRecordToSpeciesPayload(raw);
      if (!mapped) continue;

      if (recordsById.has(mapped.speciesId)) {
        const existing = recordsById.get(mapped.speciesId);
        let enriched = false;
        if (!existing.sourceUrl && mapped.sourceUrl) {
          existing.sourceUrl = mapped.sourceUrl;
          enriched = true;
        }
        if (!existing.bugGuideId && mapped.bugGuideId) {
          existing.bugGuideId = mapped.bugGuideId;
          enriched = true;
        }
        if (enriched) bugGuideEnrichedCount += 1;
        continue;
      }

      if (
        recordsById.size >= MAX_TOTAL_SPECIES ||
        addedForOrder >= MAX_BUGGUIDE_EXTRA_PER_ORDER
      ) {
        continue;
      }

      if (!mapped.englishName) continue;

      recordsById.set(mapped.speciesId, mapped);
      addedForOrder += 1;
      bugGuideAddedCount += 1;
    }
  }

  return {
    records: Array.from(recordsById.values()),
    bugGuideEnrichedCount,
    bugGuideAddedCount,
  };
}

async function seedSpecies() {
  console.log('🌱 Memulai seeding collection "species" ke Firestore...');
  const { records, bugGuideEnrichedCount, bugGuideAddedCount } = await collectSeedRecords();

  const speciesCollection = db.collection('species');
  let createdCount = 0;
  let updatedCount = 0;

  for (const item of records) {
    const docData = validateAndBuildSpeciesDoc(item);
    const docRef = speciesCollection.doc(docData.speciesId);
    const existing = await docRef.get();

    if (existing.exists) {
      updatedCount += 1;
    } else {
      createdCount += 1;
    }

    await docRef.set(docData, { merge: true });
  }

  console.log(
    `✅ Seeding selesai: ${records.length} spesies diproses (${createdCount} baru, ${updatedCount} diperbarui).`
  );
  console.log(
    `ℹ️ Sumber BugGuide API: ${bugGuideAddedCount} spesies tambahan, ${bugGuideEnrichedCount} spesies terkurasi diperkaya URL BugGuide.`
  );
}

seedSpecies()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('❌ Seeding gagal:', error);
    process.exit(1);
  });

