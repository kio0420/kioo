import { Game } from '../index.ts';

/** 固定的一局：每回合同樣的查證與命令，用來比對兩次結果 */
export function scriptedGame(seed: number): { game: Game; views: unknown[] } {
  const game = new Game(seed);
  const views: unknown[] = [game.view()];
  for (let t = 1; t <= game.view().lastTurn; t++) {
    if (t > 1 && t <= 17 && ![5, 9, 10].includes(t)) { game.recon('JZ'); if (t !== 3) game.ledger('JZ'); }
    if (t <= 17) game.airdrop('CC', t === 4 ? 2 : 4, 'food');
    if (t === 2) game.directLine('JZ');
    if (t === 3) { game.order({ unit: 'SY', kind: 'move', to: 'HS', amount: 8 }); game.order({ unit: 'HB', kind: 'sea', amount: 2 }); }
    if (t === 4) game.order({ unit: 'SY', kind: 'airlift', amount: 0.5 });
    if (t === 5) game.inspect('JZ');
    if (t === 6) game.order({ unit: 'JX', kind: 'attack', to: 'JX', direct: true });
    if (t === 7) game.mark('JZ', '敵約 12 萬？');
    if (t === 9) game.huntLeak('剿總參謀部門');
    if (t === 10) game.huntLeak('剿總參謀部門');
    if (t === 5) game.letCiviliansOut();
    // M1：徐蚌與平津
    if (t === 18) game.order({ unit: 'X7', kind: 'move', to: 'XZ' });
    if (t === 20) game.huntLeak('徐州剿總參謀部門');
    if (t === 21) game.huntLeak('徐州剿總參謀部門');
    if (t === 24) game.recon('NZ');
    if (t === 26) game.order({ unit: 'X2', kind: 'move', to: 'CGZ', direct: true });
    if (t === 30 && game.view().forces.some((f) => f.unit === 'HB' && f.node === 'TG')) game.order({ unit: 'HB', kind: 'evac' });
    if (t >= 30 && t <= 35) game.airdrop('SDJ', 2, 'ammo');
    if (t === 40) game.order({ unit: 'BP', kind: 'airlift', to: 'OUT', amount: 1 });
    views.push(game.endTurn());
  }
  return { game, views };
}
