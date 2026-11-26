const XLSX = require('./node_modules/xlsx');
const path = String.raw`C:\Users\matsi\Downloads\DSF_Provisoire_2025_CDL_modification active.xlsx`;
const outPath = String.raw`C:\Users\matsi\Downloads\DSF_Provisoire_2025_CDL_CORRIGE.xlsx`;

const wb = XLSX.readFile(path, { cellFormula: true, cellStyles: true });

const ws = wb.Sheets['bilan'];

// Fix F30 : ajouter la formule BRUT manquante pour BI (Clients)
ws['F30'] = { t: 'n', v: 0, f: "SUMIF(paramètres!$N:$N,A30,paramètres!$U:$U)" };

// Vérifier si F29 (BH) a aussi un problème - on ajoute la formule standard
// (actuellement v=0 sans formule)
if (!ws['F29'] || !ws['F29'].f) {
  ws['F29'] = { t: 'n', v: 0, f: "SUMIF(paramètres!$N:$N,A29,paramètres!$U:$U)" };
  console.log("F29 (BH) : formule ajoutée");
}

XLSX.writeFile(wb, outPath);
console.log("Fichier corrigé sauvegardé :", outPath);

// Vérification
const wb2 = XLSX.readFile(outPath, { cellFormula: true });
const ws2 = wb2.Sheets['bilan'];
console.log("bilan!F30 après correction:", JSON.stringify(ws2['F30']));
console.log("bilan!F29 après correction:", JSON.stringify(ws2['F29']));
