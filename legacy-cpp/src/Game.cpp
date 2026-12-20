#include "Game.hpp"


#include <cstdlib>
#include<iostream>

#include "GameRules.hpp"

Game::Game(int numberPlayers)
{
    for (int i = 0; i < numberPlayers; ++i) {
    state_.players.emplace_back(i);
    agents_.emplace_back(i);
}
}
PlayerView Game::getPlayerView(int playerIndex) const
{
    return buildPlayerView(state_, playerIndex);
}

void Game::dealCards()
{
    deck_ = Deck();
    deck_.shuffle();

    dealCards(state_, deck_);
}


void Game::dealCards(GameState& state, Deck& deck)
{
#ifndef NDEBUG
    for (std::size_t i = 0; i < state.players.size(); ++i) {
        const Player& player = state.players[i];

        if (player.isAlive() && !player.getHand().empty()) {
            throw std::logic_error(
                "Attempting to deal cards to a player whose hand is not empty");
        }
    }
#endif

    for (int i = 0; i < state.cardsPerPlayer; ++i) {
        for (Player& player : state.players) {
            if (!player.isAlive()) {
                continue;
            }

            Card card = deck.drawCard();

            while (state.cardsPerPlayer == 1 &&
                   card.getSuit() == Denari &&
                   card.getRank() == Asso) {
                card = deck.drawCard();
            }

            player.addCard(card);
        }
    }
}

void Game::declarations()
{
    while (state_.phase == GamePhase::Declarations) {

        PlayerView view =
            buildPlayerView(state_, state_.currentPlayer);
            
        Move move =
            agents_[state_.currentPlayer].chooseMove(view);
            if (move.type == MoveType::Declare) {
    std::cout << move.declaredTricks << '\n';
}


        GameRules::applyMove(state_, move);
        break;
    }
}

void Game::playTrick()
{
    int alivePlayers = 0;

    for (const Player& player : state_.players) {
        if (player.isAlive()) {
            ++alivePlayers;
        }
    }

    for (int i = 0; i < alivePlayers; ++i) {
        PlayerView view =
    buildPlayerView(state_, state_.currentPlayer);

    Move move =
        agents_[state_.currentPlayer].chooseMove(view);

GameRules::applyMove(state_, move);
    }
}

void Game::playRound()
{
    
    GameRules::startRound(state_);

    
    dealCards();

    
    declarations();

    

    for (int i = 0; i < state_.cardsPerPlayer; ++i) {
        
        playTrick();
    }

    
    GameRules::finishRound(state_);
}
void Game::playGame()
{
    while (!GameRules::gameFinished(state_)) {
        playRound();
    }
}
void Game::testPIMC()
{
    GameRules::startRound(state_);

    dealCards();

    declarations();
}