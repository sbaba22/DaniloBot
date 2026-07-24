cmake_minimum_required(VERSION 3.16)

project(DaniloBot LANGUAGES CXX) 

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_executable(DaniloBot
    src/main.cpp
    src/Card.cpp
    src/Deck.cpp
    src/Determinizer.cpp
    src/Game.cpp
    src/GameRules.cpp
    src/Hand.cpp
    src/MonteCarloAgent.cpp
    src/Player.cpp
    src/PlayerView.cpp
    src/Trick.cpp
    src/AnalysisEngine.cpp
    src/RolloutPolicy.cpp
)

target_include_directories(DaniloBot
    PRIVATE
        include
)

target_compile_options(DaniloBot PRIVATE
    -Wall
    -Wextra
    -Wpedantic
)