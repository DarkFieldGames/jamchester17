# jamchester17
Unity 3D jamchester game

Releases for windows, mac and ubuntu: https://github.com/DarkFieldGames/jamchester17/releases

## Play in your web browser

You need Python 3.7 or newer, and Unity 2022.3.62f3 with WebGL Build Support and an activated licence. Set `UNITY` to the editor program if Unity Hub did not install it. The project is upgraded in a copy, so this checkout stays on Unity 5.6.

```sh
python3 play_local.py
```

Your browser opens the game. Press Ctrl+C in the terminal to stop it. The first run builds the browser version into `web/`. Later runs start straight away.

**Controls:** Start begins. A/D or arrow keys move. Space jumps. Q picks up a block. K gives up the life.

To build the browser version again, run `make web`. `make play` does the same as `play_local.py`. To use another port, add `--port 9000`.
