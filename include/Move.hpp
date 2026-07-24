#ifndef MOVE_HPP
#define MOVE_HPP
#include "Card.hpp"

enum class MoveType
{
    PlayCard,
    Declare,
};

struct Move
{
    MoveType type;

    Card card;

    int declaredTricks = -1;

    bool aceHigh = true;
};
inline bool operator==(const Move& a,
                       const Move& b)
{
    return a.type == b.type &&
           a.card == b.card &&
           a.declaredTricks == b.declaredTricks &&
           a.aceHigh == b.aceHigh;
}
#endif