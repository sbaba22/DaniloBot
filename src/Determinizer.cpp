#include "Determinizer.hpp"

#include <algorithm>
#include <vector>

namespace
{

bool containsCard(const std::vector<Card>& cards, const Card& card)
{
    return std::find(cards.begin(), cards.end(), card) != cards.end();
}

void removeCard(std::vector<Card>& cards, const Card& card)
{
    auto it = std::find(cards.begin(), cards.end(), card);

    if (it != cards.end()) {
        cards.erase(it);
    }
}

}  // namespace

GameState Determinizer::generate(const PlayerView& view,
                                 std::mt19937& rng)
{
    GameState state;

    // Copia tutte le informazioni pubbliche

    state.currentPlayer = view.currentPlayer;
    state.roundNumber = view.roundNumber;
    state.cardsPerPlayer = view.cardsPerPlayer;
    state.phase = view.phase;
    state.declarationsMade = view.declarationsMade;
    state.declaredTricksTotal = view.declaredTricksTotal;
    state.currentTrick = view.currentTrick;
    state.playedCards = view.playedCards;

    // Crea tutti i giocatori

    state.players.reserve(view.players.size());

    for (int i = 0; i < static_cast<int>(view.players.size()); ++i) {

        Player player(i);

        player.setLives(view.players[i].lives);
        player.setTricksWon(view.players[i].tricksWon);
        player.setDeclaredTricks(view.players[i].declaredTricks);

        // Solo il giocatore corrente mantiene la sua mano reale

        if (i == view.playerIndex) {

            for (const Card& card : view.players[i].visibleCards) {
                player.addCard(card);
            }
        }

        state.players.push_back(player);
    }

    // =====================================================
    // Costruzione del mazzo delle carte ancora sconosciute
    // =====================================================

    std::vector<Card> remainingCards;

    for (int suit = Denari; suit <= Bastoni; ++suit) {

        for (int rank = Asso; rank <= Re; ++rank) {

            remainingCards.emplace_back(
                static_cast<Suit>(suit),
                static_cast<Rank>(rank));
        }
    }

    // Togli le carte della nostra mano

    for (const Card& card : view.players[view.playerIndex].visibleCards) {

        removeCard(remainingCards, card);
    }

    // Togli le carte già giocate

    for (const Card& card : view.playedCards) {

        removeCard(remainingCards, card);
    }

    // Togli le carte presenti nel trick corrente

    for (const PlayedCard& played :
         view.currentTrick.getPlayedCards()) {

        removeCard(remainingCards, played.playedCard);
    }
        // Mescola casualmente le carte rimaste

    std::shuffle(remainingCards.begin(), remainingCards.end(), rng);

    int nextCard = 0;

    // Distribuisce le carte agli altri giocatori

    for (int i = 0; i < static_cast<int>(state.players.size()); ++i) {

        if (i == view.playerIndex) {
            continue;
        }

        int cardsNeeded = view.players[i].handSize;

        for (int j = 0; j < cardsNeeded; ++j) {

            if (nextCard >= static_cast<int>(remainingCards.size())) {
                break;
            }

            state.players[i].addCard(remainingCards[nextCard]);
            ++nextCard;
        }
    }

    return state;
}