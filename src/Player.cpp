#include"Hand.hpp"
#include"Player.hpp"
#include <stdexcept>

Player::Player(int id)
    : id_(id)
{}
bool Player::isAlive() const
{
    return lives_ > 0;
}

void Player::addCard(const Card& card)
{
    hand_.addCard(card);
}

Card Player::playCard(int index)
{
    return hand_.playCard(index);
}

Card Player::removeCard(const Card& card)
{
    const std::vector<Card>& cards = hand_.cards();

    for (int i = 0; i < static_cast<int>(cards.size()); ++i) {
        if (cards[i] == card) {
            return hand_.playCard(i);
        }
    }

    throw std::out_of_range("Card is not in the player's hand");
}

int Player::handSize() const
{
    return hand_.handSize();
}

const std::vector<Card>& Player::getHand() const
{
    return hand_.cards();
}

void Player::addTrick()
{
    ++tricksWon_;
}

void Player::resetTricks()
{
    tricksWon_ = 0;
}

void Player::setDeclaredTricks(int tricks)
{
    tricksDeclared_ = tricks;
}

int Player::getTricksWon() const
{
    return tricksWon_;
}

int Player::getDeclaredTricks() const
{
    return tricksDeclared_;
}

int Player::getLives() const
{
    return lives_;
}

void Player::loseLives(int n)
{
    lives_ -= n;
    if (lives_ < 0)
        lives_ = 0;
}
void Player::setLives(int lives)
{
    lives_ = lives;
}

void Player::setTricksWon(int tricks)
{
    tricksWon_ = tricks;
}

