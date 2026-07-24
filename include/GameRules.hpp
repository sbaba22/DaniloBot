#ifndef GAMERULES_HPP
#define GAMERULES_HPP

#include "GameState.hpp"
#include "PlayerView.hpp"
#include "Trick.hpp"
#include"Move.hpp"

class GameRules
{
public:

    static bool roundFinished(const GameState& state);

    static bool gameFinished(const GameState& state);

    static PlayerView playerView(const GameState& state, int playerIndex);

    static void startRound(GameState& state);

    static void finishRound(GameState& state);

    static std::vector<Move> legalMoves(const GameState& state);

    static void applyMove(GameState& state, const Move& move);

    static int trickWinner(const Trick& trick);
};
#endif
