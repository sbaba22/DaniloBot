#ifndef GAMESTATE_HPP
#define GAMESTATE_HPP

#include <vector>

#include "Card.hpp"
#include "Player.hpp"
#include "Trick.hpp"

enum class GamePhase
{
    Declarations,
    Playing,
};


class GameState
{
public:
    std::vector<Player> players;

    Trick currentTrick;

    std::vector<Card> playedCards;

    int currentPlayer = 0;

    int roundNumber = 0;

    int cardsPerPlayer = 6;

    GamePhase phase = GamePhase::Declarations;

    int declarationsMade = 0;

    int declaredTricksTotal = 0;

    
};

#endif
