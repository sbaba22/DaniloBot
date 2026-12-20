#ifndef GAME_HPP
#define GAME_HPP
#include<vector>
#include"Card.hpp"
#include"Deck.hpp"
#include"Player.hpp"
#include"Trick.hpp"
#include"GameState.hpp"
#include "MonteCarloAgent.hpp"
#include "PlayerView.hpp"


class Game
{
private:
    Deck deck_;
    GameState state_;
    std::vector<MonteCarloAgent> agents_;

public:
    void testPIMC();

    Game(int numberPlayers);

    void dealCards();

    static void dealCards(GameState& state, Deck& deck);

    void declarations();

    void playTrick();

    void playRound();

    void playGame();

    PlayerView getPlayerView(int playerIndex) const;
};
#endif
