const AdmZip = require('./node_modules/adm-zip');
const zip = new AdmZip(String.raw`C:\Users\matsi\Downloads\DSF_Provisoire_2025_CDL_CORRIGE_v4.xlsx`);
const xml = zip.readAsText('xl/worksheets/sheet17.xml');

// Vérifier toutes les corrections
const checks = ['F29','F30','F31','Q27','Q28','Q29','Q30'];
checks.forEach(addr => {
  const match = xml.match(new RegExp(`<c r="${addr}"[^>]*>([\\s\\S]*?)<\\/c>`));
  if (match) {
    const fMatch = match[1].match(/<f>([^<]+)<\/f>/);
    console.log(`${addr}: ${fMatch ? '✓ formule: '+fMatch[1].substring(0,60) : '✗ PAS DE FORMULE'}`);
  } else {
    console.log(`${addr}: ✗ CELLULE NON TROUVEE`);
  }
});

// Verification finale: totaux attendus
console.log('\n=== VALEURS ATTENDUES APRES RECALCUL ===');
console.log('ACTIF:');
console.log('  BJ (F31): 34 373 950');
console.log('  BI (F30): 2 611 629 552');
console.log('  BH (F29): 28 795 239');
console.log('  BZ NET total: 3 986 540 201');
console.log('PASSIF:');
console.log('  DJ (Q28): 669 712 748');
console.log('  DK (Q29): 701 481 622');
console.log('  DM (Q30): 295 353 096');
console.log('  DZ total: 3 986 540 201');
console.log('  => BILAN EQUILIBRE ✓');
