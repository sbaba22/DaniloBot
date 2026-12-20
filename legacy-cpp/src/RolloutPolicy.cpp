#include"RolloutPolicy.hpp"
#include "GameRules.hpp"

#include<algorithm>
#include<random>

namespace
{

Move chooseRandomBest(
    const std::vector<Move>& moves,
    bool chooseMinimum,
    std::mt19937& rng)
{
    std::vector<Move> candidates;

    int targetStrength =
        moves.front().card.strength(moves.front().aceHigh);

    for (const Move& move : moves) {

        const int strength =
            move.card.strength(move.aceHigh);

        if (chooseMinimum) {

            if (strength < targetStrength)
                targetStrength = strength;
        }
        else {

            if (strength > targetStrength)
                targetStrength = strength;
        }
    }

    for (const Move& move : moves) {

        if (move.card.strength(move.aceHigh)
            == targetStrength)
        {
            candidates.push_back(move);
        }
    }

    std::uniform_int_distribution<std::size_t> dist(
    0,
    candidates.size() - 1);

return candidates[dist(rng)];
}
bool isLeading(const GameState& state)
{
    return state.currentTrick.getPlayedCards().empty();
}
}

bool RolloutPolicy::wantsTrick(const Player& player)
{
    return player.getTricksWon()
        < player.getDeclaredTricks();
}
int RolloutPolicy::tricksStillNeeded(
    const GameState& state)
{
    int total = 0;

    for (const Player& p : state.players) {

        total += std::max(
            0,
            p.getDeclaredTricks()
            - p.getTricksWon());
    }

    return total;
}
int RolloutPolicy::tricksRemaining(
    const GameState& state)
{
    return state.players.front().handSize();
}
bool RolloutPolicy::shortage(
    const GameState& state)
{
    return tricksStillNeeded(state)
        > tricksRemaining(state);
}
bool RolloutPolicy::wouldWin(const GameState& state,
                             const Move& move)
{
    Trick trick = state.currentTrick;

    trick.addCard(
        state.currentPlayer,
        move.card,
        move.aceHigh);

    return GameRules::trickWinner(trick)
           == state.currentPlayer;
}

Move RolloutPolicy::chooseWinningMove(
    const GameState& state,
    const std::vector<Move>& moves,
    std::mt19937& rng)
{
    std::vector<Move> winners;

    for (const Move& m : moves) {

        if (wouldWin(state, m))
            winners.push_back(m);
    }

    if (winners.empty())
        return chooseRandomBest(moves, true, rng);

    return chooseRandomBest(winners, true, rng);
}
Move RolloutPolicy::chooseLosingMove(
    const GameState& state,
    const std::vector<Move>& moves,
    std::mt19937& rng)
{
    std::vector<Move> losers;

    for (const Move& m : moves) {

        if (!wouldWin(state, m))
            losers.push_back(m);
    }

    if (losers.empty())
        return chooseRandomBest(moves, false, rng);

    const Player& me = state.players[state.currentPlayer];

    if (me.getDeclaredTricks() == 0)
        return chooseRandomBest(losers, false, rng);

    if (isLeading(state))
        return chooseRandomBest(losers, true, rng);

    return chooseRandomBest(losers, false, rng);
}
Move RolloutPolicy::chooseMove(
    const GameState& state,
    std::mt19937& rng)
{
    auto moves = GameRules::legalMoves(state);

    const Player& me = state.players[state.currentPlayer];

    int tricksNeeded =
        std::max(0,
                 me.getDeclaredTricks()
               - me.getTricksWon());

    bool aggressive = shortage(state);

    // Ho dichiarato 0: devo perdere ad ogni costo.
    if (me.getDeclaredTricks() == 0)
        return chooseLosingMove(state, moves, rng);

    // Mi servono ancora prese.
    if (tricksNeeded > 0) {

        // Se mancano prese a tutti bisogna prenderle appena possibile.
        if (aggressive)
            return chooseWinningMove(state, moves, rng);

        // Se apro la presa, preferisco non vincerla subito.
        if (state.currentTrick.getPlayedCards().empty())
            return chooseLosingMove(state, moves, rng);

        // Se gioco dopo qualcun altro, provo a vincere con la carta minima.
        return chooseWinningMove(state, moves, rng);
    }

    // Ho già raggiunto il contratto.
    return chooseLosingMove(state, moves, rng);
}
