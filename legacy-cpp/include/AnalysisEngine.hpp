#ifndef ANALYSISENGINE_HPP
#define ANALYSISENGINE_HPP


#include "GameState.hpp"
#include "MonteCarloAgent.hpp"
#include "Card.hpp"
#include "Move.hpp"
#include "PlayerView.hpp"
#include "GameRules.hpp"

#include <vector>
#include <random>


class AnalysisEngine
{
public:

    explicit AnalysisEngine(int numberOfPlayers);

    void setMyPlayer(int index);

    void setRound(int round);

    void setHand(const std::vector<Card>& hand);

    void setLives(int player,
                  int lives);

    void setDeclaration(int player,
                        int declaration);

    SearchResult analyze();
    void setCurrentPlayer(int player);
    void setPhase(GamePhase phase);
    void playCard(int playerIndex,const Card& card,bool highAce = false);

    void newTrick();
    int currentPlayer() const;

    bool trickFinished() const;

    bool roundFinished() const;

    void finishTrick();


private:

    PlayerView view_;

    MonteCarloAgent agent_;

    int numberOfPlayers_;

    VisiblePlayer& me();

    const VisiblePlayer& me() const;

    VisiblePlayer& player(int index);

    void ensurePlayers();
};
#endif