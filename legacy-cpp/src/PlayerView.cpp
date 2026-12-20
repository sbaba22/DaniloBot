#include "PlayerView.hpp"

PlayerView buildPlayerView(const GameState& state, int playerIndex)
{
    PlayerView view;

    view.playerIndex = playerIndex;
    view.currentPlayer = state.currentPlayer;
    view.roundNumber = state.roundNumber;
    view.cardsPerPlayer = state.cardsPerPlayer;
    view.phase = state.phase;
    view.declarationsMade = state.declarationsMade;
    view.declaredTricksTotal = state.declaredTricksTotal;

    view.currentTrick = state.currentTrick;
    view.playedCards = state.playedCards;

    view.players.reserve(state.players.size());

    for (int i = 0; i < static_cast<int>(state.players.size()); ++i) {
        const Player& player = state.players[i];

        VisiblePlayer visiblePlayer;

        visiblePlayer.lives = player.getLives();
        visiblePlayer.tricksWon = player.getTricksWon();
        visiblePlayer.declaredTricks = player.getDeclaredTricks();
        visiblePlayer.handSize = player.getHand().size();

        if (i == playerIndex) {
            visiblePlayer.visibleCards.assign(
                player.getHand().begin(),
                player.getHand().end());
        }

        view.players.push_back(std::move(visiblePlayer));
    }

    return view;
}