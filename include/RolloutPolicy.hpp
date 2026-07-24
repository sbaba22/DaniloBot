#pragma once

#include "GameState.hpp"
#include "Move.hpp"

#include <random>

class RolloutPolicy
{
public:

    static Move chooseMove(const GameState& state,
                           std::mt19937& rng);

private:

    static bool wantsTrick(const Player& player);

    static int tricksStillNeeded(const GameState& state);

    static int tricksRemaining(const GameState& state);

    static bool shortage(const GameState& state);

    static bool wouldWin(const GameState& state,
                         const Move& move);

    static Move chooseWinningMove(
    const GameState& state,
    const std::vector<Move>& moves,
    std::mt19937& rng);

    static Move chooseLosingMove(
        const GameState& state,
        const std::vector<Move>& moves,
        std::mt19937& rng);

};