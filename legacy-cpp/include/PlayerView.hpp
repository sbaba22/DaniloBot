#ifndef PLAYERVIEW_HPP
#define PLAYERVIEW_HPP

#include <vector>

#include "Card.hpp"
#include "GameState.hpp"

struct VisiblePlayer
{
    int lives;
    int tricksWon;
    int declaredTricks = -1;
    int handSize;
    std::vector<Card> visibleCards;
};

struct PlayerView
{
    int playerIndex;
    int currentPlayer;
    int roundNumber;
    int cardsPerPlayer;
    GamePhase phase;
    int declarationsMade;
    int declaredTricksTotal;

    std::vector<VisiblePlayer> players;
    Trick currentTrick;
    std::vector<Card> playedCards;
    std::vector<Card> unknownCards;
    
};
PlayerView buildPlayerView(const GameState& state,
                           int playerIndex);
#endif
