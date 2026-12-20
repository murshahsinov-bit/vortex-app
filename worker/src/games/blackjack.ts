import { randomInt } from '../lib/rng';

export type Card = { r: string; s: string; v: number }; // rank, suit, value
const RANKS = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'] as const;
const SUITS = ['♠','♥','♦','♣'] as const;

function cardValue(r: string): number {
  if (r === 'A') return 11;
  if (['J','Q','K'].includes(r)) return 10;
  return parseInt(r, 10);
}

export function makeDeck(): Card[] {
  const deck: Card[] = [];
  for (const s of SUITS) for (const r of RANKS) deck.push({ r, s, v: cardValue(r) });
  // shuffle
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function handValue(cards: Card[]): { total: number; soft: boolean } {
  let total = cards.reduce((s, c) => s + c.v, 0);
  let aces = cards.filter((c) => c.r === 'A').length;
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  const soft = aces > 0 && total <= 21;
  return { total, soft };
}

export interface BjState {
  deck: Card[];
  player: Card[];
  dealer: Card[];
  betKopecks: number;
  doubled: boolean;
  over: boolean;
  result?: 'player_blackjack' | 'dealer_blackjack' | 'player_win' | 'dealer_win' | 'push' | 'player_bust' | 'dealer_bust';
  payoutKopecks?: number;
}

export function startBlackjack(betKopecks: number): BjState {
  const deck = makeDeck();
  const player = [deck.pop()!, deck.pop()!];
  const dealer = [deck.pop()!, deck.pop()!];
  const state: BjState = { deck, player, dealer, betKopecks, doubled: false, over: false };
  return settleNaturals(state);
}

function settleNaturals(state: BjState): BjState {
  const pv = handValue(state.player).total;
  const dv = handValue(state.dealer).total;
  const pBj = pv === 21 && state.player.length === 2;
  const dBj = dv === 21 && state.dealer.length === 2;
  if (pBj || dBj) {
    state.over = true;
    if (pBj && dBj) { state.result = 'push'; state.payoutKopecks = state.betKopecks; }
    else if (pBj) { state.result = 'player_blackjack'; state.payoutKopecks = Math.floor(state.betKopecks * 2.5); } // 3:2
    else { state.result = 'dealer_blackjack'; state.payoutKopecks = 0; }
  }
  return state;
}

export function bjHit(state: BjState): BjState {
  if (state.over) throw new Error('Game over');
  state.player.push(state.deck.pop()!);
  const pv = handValue(state.player).total;
  if (pv > 21) {
    state.over = true;
    state.result = 'player_bust';
    state.payoutKopecks = 0;
  } else if (pv === 21) {
    return bjStand(state);
  }
  return state;
}

export function bjStand(state: BjState): BjState {
  if (state.over) throw new Error('Game over');
  // dealer draws to 17 (stands on soft 17)
  while (true) {
    const v = handValue(state.dealer);
    if (v.total < 17 || (v.total === 17 && v.soft && state.dealer.length === 2)) {
      // simple: stand on all 17s for clarity
      if (v.total < 17) { state.dealer.push(state.deck.pop()!); continue; }
    }
    if (v.total < 17) { state.dealer.push(state.deck.pop()!); continue; }
    break;
  }
  const pv = handValue(state.player).total;
  const dv = handValue(state.dealer).total;
  state.over = true;
  const bet = state.doubled ? state.betKopecks * 2 : state.betKopecks;
  if (dv > 21) { state.result = 'dealer_bust'; state.payoutKopecks = bet * 2; }
  else if (pv > dv) { state.result = 'player_win'; state.payoutKopecks = bet * 2; }
  else if (pv < dv) { state.result = 'dealer_win'; state.payoutKopecks = 0; }
  else { state.result = 'push'; state.payoutKopecks = bet; }
  return state;
}

export function bjDouble(state: BjState): BjState {
  if (state.over) throw new Error('Game over');
  if (state.player.length !== 2) throw new Error('Double only allowed on first move');
  state.doubled = true;
  state.player.push(state.deck.pop()!);
  const pv = handValue(state.player).total;
  if (pv > 21) {
    state.over = true;
    state.result = 'player_bust';
    state.payoutKopecks = 0;
    return state;
  }
  return bjStand(state);
}

export function publicBjState(state: BjState) {
  const hideDealer = !state.over;
  return {
    player: state.player,
    dealer: hideDealer ? [state.dealer[0], { r: '?', s: '', v: 0 }] : state.dealer,
    playerValue: handValue(state.player).total,
    dealerValue: hideDealer ? cardValue(state.dealer[0].r) : handValue(state.dealer).total,
    doubled: state.doubled,
    over: state.over,
    result: state.result || null,
    payoutKopecks: state.payoutKopecks ?? null,
    betKopecks: state.betKopecks,
  };
}
