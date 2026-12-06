// ════════════════════════════════════════════════════════════
//  Cas de référence : deux balances Sage 100 (SYSCOHADA) au 30/09/2025
//  et au 30/09/2026, dont les états ont été établis à la main.
//  Les fichiers du client ne sont pas dans le dépôt : indiquer leur
//  dossier dans CDL_BALANCE_DIR (sinon le test est ignoré).
//    CDL_BALANCE_DIR=C:\…\CDL_Analyse_2025_2026 npm test
// ════════════════════════════════════════════════════════════
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { parseTrialBalance } from './trial-balance.parser';
import { buildSyscohadaBalanceSheet, buildSyscohadaIncomeStatement } from './syscohada-statements';

const dir = process.env.CDL_BALANCE_DIR;
const file = (year: number) => dir && path.join(dir, `Import_VisionR+_balance_${year}_01-01_au_30-09.csv`);
const available = !!dir && fs.existsSync(file(2025)!) && fs.existsSync(file(2026)!);

describe('cas de référence CDL (balances Sage 2025 et 2026 au 30/09)', { skip: available ? false : 'CDL_BALANCE_DIR non renseigné' }, () => {
  const n1 = available ? parseTrialBalance(fs.readFileSync(file(2025)!)).lines : [];
  const n  = available ? parseTrialBalance(fs.readFileSync(file(2026)!)).lines : [];
  const at = <T extends { ref: string }>(lines: T[], ref: string) => lines.find((l) => l.ref === ref)!;

  it('compte de résultat : 185 960 994 (2025, 9 mois) et 1 254 691 000 (2026)', () => {
    const cr = buildSyscohadaIncomeStatement(n, n1);
    assert.deepEqual(cr.resultat_net, { n: 1_254_691_000, n1: 185_960_994 });
    assert.deepEqual(cr.chiffre_affaires, { n: 4_060_119_229, n1: 2_909_640_247 });
    assert.deepEqual([at(cr.lines, 'XD').n, at(cr.lines, 'XD').n1], [1_254_691_000, 208_990_819]);
    assert.deepEqual([at(cr.lines, 'XC').n, at(cr.lines, 'XC').n1], [2_050_659_109, 919_439_594]);
    assert.deepEqual(cr.non_classes, []);
  });

  it('bilan au 30/09/2026 : total 5 225 019 633, équilibré, colonne N-1 équilibrée', () => {
    const b = buildSyscohadaBalanceSheet(n, n1);
    assert.equal(b.is_balanced, true);
    assert.deepEqual(b.total_actif, { n: 5_225_019_633, n1: 2_912_619_737 });
    assert.deepEqual(b.total_passif, { n: 5_225_019_633, n1: 2_912_619_737 });
    // Sous-totaux du classeur de référence (net)
    const actif = (ref: string) => [at(b.actif, ref).n.net, at(b.actif, ref).n1!.net];
    const passif = (ref: string) => [at(b.passif, ref).n, at(b.passif, ref).n1];
    assert.deepEqual(actif('AZ'), [1_093_193_103, 1_043_909_663]);
    assert.deepEqual(actif('BK'), [3_242_661_769, 1_606_474_259]);
    assert.deepEqual(actif('BT'), [889_164_761, 261_201_176]);
    assert.deepEqual(actif('BU'), [0, 1_034_639]);
    assert.deepEqual(passif('CJ'), [1_254_691_000, 185_960_994]);
    assert.deepEqual(passif('CP'), [2_376_569_011, 644_992_277]);
    assert.deepEqual(passif('DD'), [354_698_105, 347_007_881]);
    assert.deepEqual(passif('DP'), [2_483_447_042, 1_917_846_967]);
    assert.deepEqual(passif('DT'), [10_305_475, 2_772_612]);
    assert.deepEqual(b.non_classes, []);
  });
});
