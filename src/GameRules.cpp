#include "GameRules.hpp"

#include <stdexcept>
#include <iostream>

bool GameRules::roundFinished(const GameState& state)
{
    if (state.phase != GamePhase::Playing) {
        return false;
    }

    for (const Player& player : state.players) {
        if (player.isAlive() && !player.getHand().empty()) {
            return false;
        }
    }

    return state.currentTrick.getPlayedCards().empty();
}

bool GameRules::gameFinished(const GameState& state)
{
    int alivePlayers = 0;

    for (const Player& player : state.players) {
        if (player.isAlive()) {
            ++alivePlayers;
        }
    }

    return alivePlayers <= 1;
}

PlayerView GameRules::playerView(const GameState& state, int playerIndex)
{
    if (playerIndex < 0 ||
        playerIndex >= static_cast<int>(state.players.size())) {
        throw std::out_of_range("Invalid player index");
    }

    PlayerView view{
        playerIndex,
        state.currentPlayer,
        state.roundNumber,
        state.cardsPerPlayer,
        state.phase,
        state.declarationsMade,
        state.declaredTricksTotal,
        {},
        state.currentTrick,
        state.playedCards,
        {},
    };

    const bool oneCardRound = state.cardsPerPlayer == 1;

    for (int i = 0; i < static_cast<int>(state.players.size()); ++i) {
        const Player& player = state.players[i];
        VisiblePlayer visiblePlayer{
            player.getLives(),
            player.getTricksWon(),
            player.getDeclaredTricks(),
            player.handSize(),
            {}
        };

        if ((!oneCardRound && i == playerIndex) ||
            (oneCardRound && i != playerIndex)) {
            visiblePlayer.visibleCards = player.getHand();
        }

        view.players.push_back(visiblePlayer);
    }

    return view;
}

void GameRules::startRound(GameState& state)
{
    for (Player& player : state.players) {
        if (player.isAlive()) {
            player.resetTricks();
        }
    }

    state.phase = GamePhase::Declarations;
    state.declarationsMade = 0;
    state.declaredTricksTotal = 0;

    while (!state.players[state.currentPlayer].isAlive()) {
        state.currentPlayer =
            (state.currentPlayer + 1) % state.players.size();
    }
}

void GameRules::finishRound(GameState& state)
{
    
    if (!roundFinished(state)) {
        std::cerr << "\n========== FINISH ROUND DEBUG ==========\n";
std::cerr << "Phase: " << static_cast<int>(state.phase) << '\n';
std::cerr << "Current trick size: "
          << state.currentTrick.getPlayedCards().size() << '\n';
        throw std::invalid_argument("Cannot finish an incomplete round");
    }

    for (Player& player : state.players) {
        if (player.isAlive()) {
            const int error =
                player.getDeclaredTricks() - player.getTricksWon();

            player.loseLives(error < 0 ? -error : error);
        }
    }

    // Le carte del round sono finite: azzera lo stato del round
    state.playedCards.clear();
    state.currentTrick.clear();

    ++state.roundNumber;

    if (state.cardsPerPlayer == 1) {
        state.cardsPerPlayer = 6;
    } else {
        --state.cardsPerPlayer;
    }
}

std::vector<Move> GameRules::legalMoves(const GameState& state)
{
    std::vector<Move> moves;

    if (state.currentPlayer < 0 ||
        state.currentPlayer >= static_cast<int>(state.players.size())) {
        return moves;
    }

    const Player& player = state.players[state.currentPlayer];

    if (!player.isAlive()) {
        return moves;
    }

    if (state.phase == GamePhase::Declarations) {
        int alivePlayers = 0;

        for (const Player& current : state.players) {
            if (current.isAlive()) {
                ++alivePlayers;
            }
        }

        const int forbiddenDeclaration =
            state.cardsPerPlayer - state.declaredTricksTotal;
        const bool isLastDeclaration =
            state.declarationsMade == alivePlayers - 1;

        for (int declaration = 0;
             declaration <= state.cardsPerPlayer;
             ++declaration) {
            if (isLastDeclaration && declaration == forbiddenDeclaration) {
                continue;
            }

            moves.push_back(
                {MoveType::Declare, Card(Denari, Asso), declaration, false});
        }

        return moves;
    }

    for (const Card& card : player.getHand()) {
        moves.push_back({MoveType::PlayCard, card, -1, false});

        if (card.getSuit() == Denari && card.getRank() == Asso) {
            moves.push_back({MoveType::PlayCard, card, -1, true});
        }
    }

    return moves;
}

void GameRules::applyMove(GameState& state, const Move& move)
{
    Player& player = state.players.at(state.currentPlayer);

    if (move.type == MoveType::Declare) {
        int alivePlayers = 0;

        for (const Player& current : state.players) {
            if (current.isAlive()) {
                ++alivePlayers;
            }
        }

        const bool isLastDeclaration =
            state.declarationsMade == alivePlayers - 1;

        if (state.phase != GamePhase::Declarations ||
            move.declaredTricks < 0 ||
            move.declaredTricks > state.cardsPerPlayer ||
            (isLastDeclaration &&
             state.declaredTricksTotal + move.declaredTricks ==
                 state.cardsPerPlayer)) {
            throw std::invalid_argument("Invalid declaration move");
        }

        player.setDeclaredTricks(move.declaredTricks);
        state.declaredTricksTotal += move.declaredTricks;
        ++state.declarationsMade;

        do {
            state.currentPlayer =
                (state.currentPlayer + 1) % state.players.size();
        } while (!state.players[state.currentPlayer].isAlive());

        if (state.declarationsMade == alivePlayers) {
            state.phase = GamePhase::Playing;
        }

        return;
    }

    if (state.phase != GamePhase::Playing) {
        throw std::invalid_argument("A card cannot be played during declarations");
    }

    Card card = player.removeCard(move.card);
    const bool highAce = card.getSuit() == Denari &&
                         card.getRank() == Asso &&
                         move.aceHigh;

    state.currentTrick.addCard(state.currentPlayer, card, highAce);
    state.playedCards.push_back(card);

    int activePlayers = 0;

    for (const Player& current : state.players) {
        if (current.isAlive()) {
            ++activePlayers;
        }
    }

    if (state.currentTrick.isComplete(activePlayers)) {
        const int winner = trickWinner(state.currentTrick);
        state.players[winner].addTrick();
        state.currentPlayer = winner;
        state.currentTrick.clear();
        return;
    }

    do {
        state.currentPlayer = (state.currentPlayer + 1) % state.players.size();
    } while (!state.players[state.currentPlayer].isAlive());
}

int GameRules::trickWinner(const Trick& trick)
{
    const auto& playedCards = trick.getPlayedCards();

    int winner = 0;//indice del vettore playedCards 

    for (int i = 1; i < static_cast<int>(playedCards.size()); ++i) {

        const PlayedCard& current = playedCards[i];
        const PlayedCard& best = playedCards[winner];

       bool currentHighAce =
    current.playedCard.getSuit() == Denari &&
    current.playedCard.getRank() == Asso &&
    current.highAce;

if (currentHighAce) {
    winner = i;
    continue;
}

bool bestHighAce =
    best.playedCard.getSuit() == Denari &&
    best.playedCard.getRank() == Asso &&
    best.highAce;

if (bestHighAce) {
    continue;
}
        // 2. Confronto del seme
        if (current.playedCard.getSuit() < best.playedCard.getSuit()) {
            winner = i;
        }

        // 3. Se il seme è uguale, confronto del rango
        else if (current.playedCard.getSuit() == best.playedCard.getSuit() &&
                 current.playedCard.getRank() > best.playedCard.getRank()) {
            winner = i;
        }
    }

    return playedCards[winner].playerId;
}
