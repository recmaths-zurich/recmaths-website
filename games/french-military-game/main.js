const gameCanvas = document.getElementById("game-canvas")
const gameContext = gameCanvas.getContext("2d")
const enemySelect = document.getElementById("enemy-selection")
const gameInfoOut = document.getElementById("game-info-out")

function getNodeRadiusPixels(canvas) {
    return canvas.height / 16
}

const player0Color = "#c22ff1"
const player1Color = "#62db3d"
const moveAnimationMs = 500
const minComputerThinkMs = 1000

function smoothstep(t) {
    return Math.max(Math.min(t * t * (3 - 2 * t), 1), 0)
}

class GameGraphGrid {

    constructor(width, height) {
        this.width = width
        this.height = height
        this.nodesReachableFromNode = new Map(Array.from({length: this.size}, (_, i) => [i, new Set()]))
    }

    get size() {
        return this.width * this.height
    }

    addEdge(v1, v2) {
        this.nodesReachableFromNode.get(v1).add(v2)
        this.nodesReachableFromNode.get(v2).add(v1)
    }

    addEdges(edges) {
        for (const [v1, v2] of edges) {
            this.addEdge(v1, v2)
        }
    }

    hasEgde(v1, v2) {
        return this.nodesReachableFromNode.get(v1).has(v2)
    }

    getVertexPosition(v) {
        return {
            x: v % this.width,
            y: Math.floor(v / this.width)
        }
    }

    getEdgedNodes() {
        return Array
            .from({ length: this.size }, (_, i) => i)
            .filter(v => this.nodesReachableFromNode.get(v).size > 0)
    }

    getNodesReachableFrom(v) {
        return this.nodesReachableFromNode.get(v)
    }

    getAllEdges() {
        return new Set(
            this.getEdgedNodes()
                .map(v1 => Array.from(this.nodesReachableFromNode.get(v1)).filter(v2 => v1 < v2).map(v2 => [v1, v2]))
                .flat()
        )
    }

}

function makeMilitaryGameGraph() {
    const graph = new GameGraphGrid(5, 3)

    // please please please ignore how horribly unnecessary this is. It works!
    graph.addEdges([
        [1, 2], [1, 5], [1, 6], [1, 7],
        [5, 1], [5, 6], [5, 11],
        [11, 5], [11, 6], [11, 7], [11, 12],
        [7, 1], [7, 2], [7, 3], [7, 6], [7, 8], [7, 11], [7, 12], [7, 13],
        [3, 2], [3, 7], [3, 8], [3, 9],
        [13, 12], [13, 7], [13, 8], [13, 9],
        [9, 3], [9, 8], [9, 13]
    ])

    return graph
}

class MilitaryGame {

    constructor() {
        this.graph = makeMilitaryGameGraph()
        this.player0Pos = [1, 5, 11]
        this.player1Pos = 7

        this.stateHistory = []
        this._clickableCache = new Map()

        this.playerAnimations = []
    }

    makeGameCopy() {
        const newInstance = new MilitaryGame()
        for (let i = 0; i < this.player0Pos.length; i++) {
            newInstance.player0Pos[i] = this.player0Pos[i]
        }
        newInstance.player1Pos = this.player1Pos
        newInstance.stateHistory = JSON.parse(JSON.stringify(this.stateHistory))
        return newInstance
    }

    addAnimation(dotIndex, v1, v2, durationMs, startMs) {
        this.playerAnimations.push([dotIndex, v1, v2, startMs ?? performance.now(), durationMs])
    }

    getRelevantAnimations(currTime) {
        const relevantAnimations = new Set()

        const deleteMarks = this.playerAnimations.map(a => false)
        let i = 0
        for (const playerAnimation of this.playerAnimations) {
            const [dotIndex, v1, v2, startMs, durationMs] = playerAnimation
            if (currTime > startMs + durationMs) {
                deleteMarks[i] = true
            } else if (currTime > startMs) {
                relevantAnimations.add(playerAnimation)
            }
            i++
        }

        this.playerAnimations = this.playerAnimations.filter((_, i) => !deleteMarks[i])
        return relevantAnimations
    }

    _lerp(p1, p2, t) {
        const diff = { x: p2.x - p1.x, y: p2.y - p1.y }
        return { x: p1.x + diff.x * t, y: p1.y + diff.y * t }
    }

    getDotCanvasPositions(canvas) {
        const currTime = performance.now()

        const p0s = this.player0Pos
        const dots = [
            { color: player0Color, pos: this.vertexToCanvasPos(p0s[0], canvas) },
            { color: player0Color, pos: this.vertexToCanvasPos(p0s[1], canvas) },
            { color: player0Color, pos: this.vertexToCanvasPos(p0s[2], canvas) },
            { color: player1Color, pos: this.vertexToCanvasPos(this.player1Pos, canvas) },
        ]

        const relevantAnimations = this.getRelevantAnimations(currTime)
        for (const [dotIndex, v1, v2, startMs, durationMs] of relevantAnimations) {
            const progress = (currTime - startMs) / durationMs
            const p1 = this.vertexToCanvasPos(v1, canvas)
            const p2 = this.vertexToCanvasPos(v2, canvas)

            dots[dotIndex].pos = this._lerp(p1, p2, smoothstep(progress))
        }

        return dots
    }

    get turnCount() {
        return this.stateHistory.length
    }

    toUniqueStateString() {
        return `${this.player0Pos},${this.player1Pos},${this.activePlayerIndex}`
    }

    get activePlayerIndex() {
        return this.turnCount % 2
    }

    isBackwardMove(v1, v2) {
        const posV1 = this.graph.getVertexPosition(v1)
        const posV2 = this.graph.getVertexPosition(v2)
        return posV2.x < posV1.x
    }

    isLegalPlayer0Move(v1, v2) {
        return (
            this.player0Pos.includes(v1)
            && !this.player0Pos.includes(v2)
            && v2 != this.player1Pos
            && this.graph.hasEgde(v1, v2)
            && !this.isBackwardMove(v1, v2)
        )
    }

    isLegalPlayer1Move(v1, v2) {
        return (
            v1 == this.player1Pos
            && this.graph.hasEgde(v1, v2)
            && !this.player0Pos.includes(v2)
        )
    }

    isLegalMove(v1, v2) {
        return this.activePlayerIndex == 0
            ? this.isLegalPlayer0Move(v1, v2)
            : this.isLegalPlayer1Move(v1, v2)
    }

    makePlayer0Move(v1, v2) {
        if (!this.isLegalPlayer0Move(v1, v2)) {
            throw new Error(`Illegal move from ${v1} to ${v2} for player 0`)
        }

        this.stateHistory.push(this.toUniqueStateString())

        const v1Index = this.player0Pos.indexOf(v1)
        this.player0Pos[v1Index] = v2

        this.addAnimation(v1Index, v1, v2, moveAnimationMs)
    }

    makePlayer1Move(v1, v2) {
        if (!this.isLegalPlayer1Move(v1, v2)) {
            throw new Error(`Illegal move from ${v1} to ${v2} for player 1`)
        }

        this.stateHistory.push(this.toUniqueStateString())
        this.player1Pos = v2
        this.addAnimation(3, v1, v2, moveAnimationMs)
    }

    makeMove(v1, v2) {
        return this.activePlayerIndex == 0
            ? this.makePlayer0Move(v1, v2)
            : this.makePlayer1Move(v1, v2)
    }

    getLegalPlayer0Moves(fromVertex) {
        if (!this.player0Pos.includes(fromVertex)) {
            throw new Error(`Invalid fromVertex!`)
        }
        return Array.from(this.graph.getNodesReachableFrom(fromVertex))
            .filter(v => this.isLegalPlayer0Move(fromVertex, v))
    }

    getLegalPlayer1Moves() {
        return Array.from(this.graph.getNodesReachableFrom(this.player1Pos))
            .filter(v => this.isLegalPlayer1Move(this.player1Pos, v))
    }

    getLegalMoves() {
        if (this.activePlayerIndex === 0) {
            return this.player0Pos.map(v1 => this.getLegalPlayer0Moves(v1).map(v2 => [v1, v2])).flat()
        } else {
            return this.getLegalPlayer1Moves().map(v2 => [this.player1Pos, v2])
        }
    }

    vertexToCanvasPos(v, canvas) {
        const paddingPixels = getNodeRadiusPixels(canvas) * 2

        const {x, y} = this.graph.getVertexPosition(v)
        return {
            x: paddingPixels + x * ((canvas.width  - paddingPixels * 2) / (this.graph.width - 1)),
            y: paddingPixels + y * ((canvas.height - paddingPixels * 2) / (this.graph.height - 1)),
        }
    }

    canvasPosToVertex(p, canvas) {
        for (const v of this.graph.getEdgedNodes()) {
            const vp = this.vertexToCanvasPos(v, canvas)
            const distance = Math.sqrt((vp.x - p.x) ** 2 + (vp.y - p.y) ** 2)
            if (distance <= getNodeRadiusPixels(canvas)) {
                return v
            }
        }

        return null
    }

    getClickableVertices(selectedVertex) {
        const cacheKey = `${this.toUniqueStateString()},${selectedVertex}`
        if (this._clickableCache.has(cacheKey)) {
            return this._clickableCache.get(cacheKey)
        }

        const vertices = this._getClickableVertices(selectedVertex)
        this._clickableCache.set(cacheKey, vertices)
        return vertices
    }

    _getClickableVertices(selectedVertex) {
        if (this.isOver()) {
            return new Set()
        }

        const vertices = []

        if (this.activePlayerIndex === 0) {
            for (const v1 of this.player0Pos) {
                for (const v2 of this.graph.getNodesReachableFrom(v1)) {
                    if (this.isLegalPlayer0Move(v1, v2)) {
                        if (selectedVertex === null) {
                            vertices.push(v1)
                        } else if (v1 === selectedVertex) {
                            vertices.push(v2)
                        }
                    }
                }
            }
        } else {
            const v1 = this.player1Pos
            for (const v2 of this.graph.getNodesReachableFrom(v1)) {
                if (this.isLegalPlayer1Move(v1, v2)) {
                    if (selectedVertex === null) {
                        vertices.push(v1)
                    } else if (v1 === selectedVertex) {
                        vertices.push(v2)
                    }
                }
            }
        }

        return new Set(vertices)
    }

    hasPlayer0Won() {
        return (
            this.activePlayerIndex === 1
            && this.getLegalPlayer1Moves().length === 0
        )
    }

    hasPlayer1WonByGoingLeft() {
        const minPlayer0X = Math.min(...Array.from(this.player0Pos).map(v => this.graph.getVertexPosition(v).x))
        return this.graph.getVertexPosition(this.player1Pos).x < minPlayer0X
    }

    hasPlayer1Won() {
        if (this.hasPlayer1WonByGoingLeft()) {
            return true
        }

        // there is a smarter way of doing this, but it works!
        // (we're counting if there's a threefold repetition)
        const newStateHistory = this.stateHistory.concat([this.toUniqueStateString()])
        const allStateStrings = Array.from(
            new Set(newStateHistory)
        )

        const stateCount = new Map(allStateStrings.map(s => [s, 0]))
        let maxStateCount = 0
        for (const stateString of newStateHistory) {
            const count = stateCount.get(stateString) + 1
            stateCount.set(stateString, count)
            maxStateCount = Math.max(count, maxStateCount)
        }

        return maxStateCount >= 3
    }

    getWinner() {
        if (this.hasPlayer0Won()) {
            return 0
        } else if (this.hasPlayer1Won()) {
            return 1
        }
        return null
    }

    isOver() {
        return this.getWinner() !== null
    }

    drawToCanvas(context, selectedVertex) {
        const canvas = context.canvas

        let foregroundColor = "black"
        let backgroundColor = "white"

        if (document.body.dataset.style === "dark") {
            [foregroundColor, backgroundColor] = [backgroundColor, foregroundColor]
        }

        canvas.width = canvas.clientWidth
        canvas.height = canvas.clientHeight

        let relevantPlayer = this.activePlayerIndex
        if (this.isOver()) {
            relevantPlayer = this.getWinner()
        }
        context.fillStyle = relevantPlayer == 0 ? player0Color : player1Color
        context.globalAlpha = 0.1
        context.fillRect(0, 0, canvas.width, canvas.height)
        context.fill()
        context.globalAlpha = 1
        context.clearRect(0, 0, canvas.width, canvas.height)

        const clickableVertices = this.getClickableVertices(selectedVertex)

        for (const [v1, v2] of this.graph.getAllEdges()) {
            const canvasPos1 = this.vertexToCanvasPos(v1, canvas)
            const canvasPos2 = this.vertexToCanvasPos(v2, canvas)

            context.lineWidth = 1
            context.strokeStyle = foregroundColor
            context.beginPath()
            context.moveTo(canvasPos1.x, canvasPos1.y)
            context.lineTo(canvasPos2.x, canvasPos2.y)
            context.stroke()
        }

        for (const vertex of this.graph.getEdgedNodes()) {
            const canvasPos = this.vertexToCanvasPos(vertex, canvas)

            context.fillStyle = backgroundColor
            context.strokeStyle = foregroundColor
            context.lineWidth = 1

            context.beginPath()
            context.arc(canvasPos.x, canvasPos.y, getNodeRadiusPixels(canvas), 0, Math.PI * 2)
            context.fill()
            context.stroke()
        }

        const dots = this.getDotCanvasPositions(canvas)
        for (const { color, pos } of dots) {
            context.fillStyle = color
            context.strokeStyle = foregroundColor
            context.lineWidth = 1

            context.beginPath()
            context.arc(pos.x, pos.y, getNodeRadiusPixels(canvas), 0, Math.PI * 2)
            context.fill()
            context.stroke()
        }

        for (const vertex of this.graph.getEdgedNodes()) {
            if (!clickableVertices.has(vertex) && vertex !== selectedVertex) {
                continue
            }

            const canvasPos = this.vertexToCanvasPos(vertex, canvas)
            context.strokeStyle = foregroundColor
            context.lineWidth = Math.max(canvas.height / 100, 4)

            if (selectedVertex === vertex) {
                context.setLineDash([])
            } else {
                context.setLineDash([10, 10])
            }

            context.beginPath()
            context.arc(canvasPos.x, canvasPos.y, getNodeRadiusPixels(canvas), 0, Math.PI * 2)
            context.stroke()
        }

        context.setLineDash([])
    }

}

function canvasPosFromEvent(event) {
    let x = 0, y = 0

    if (event.touches && event.touches[0]) {
        x = event.touches[0].clientX
        y = event.touches[0].clientY
    } else if (event.originalEvent && event.originalEvent.changedTouches[0]) {
        x = event.originalEvent.changedTouches[0].clientX
        y = event.originalEvent.changedTouches[0].clientY
    } else if (event.clientX !== undefined && event.clientY !== undefined) {
        x = event.clientX
        y = event.clientY
    } else if (event.changedTouches && event.changedTouches.length > 0) {
        x = event.changedTouches[0].clientX
        y = event.changedTouches[0].clientY
    }

    const rect = gameCanvas.getBoundingClientRect()
    return { x: x - rect.left, y: y - rect.top }
}

gameCanvas.addEventListener("mousemove", event => {
    const pos = canvasPosFromEvent(event)
    const vertex = militaryGame.canvasPosToVertex(pos, gameCanvas)
    if (vertex === null) {
        gameCanvas.style.cursor = "default"
    } else {
        gameCanvas.style.cursor = "pointer"
    }
})

let selectedVertex = null

function getObviousSelectionForVertex() {
    const clickableVertices = militaryGame.getClickableVertices(null)
    if (clickableVertices.size === 1) {
        return Array.from(clickableVertices)[0]
    }
    return null
}

// let checkCount = 0

// function isPositionWinningRecurse(game) {
//     checkCount++

//     if (checkCount > 1_000_000) throw new Error("oops")

//     const winner = game.getWinner()
//     if (winner !== null) {
//         return winner === game.activePlayerIndex
//     }

//     for (const move of game.getLegalMoves()) {
//         const newGame = game.makeGameCopy()
//         newGame.makeMove(move[0], move[1])

//         if (!isPositionWinningRecurse(newGame)) {
//             return true
//         }
//     }

//     return false
// }

// function findBestMove(game) {
//     for (const move of game.getLegalMoves()) {
//         const newGame = game.makeGameCopy()
//         newGame.makeMove(move[0], move[1])
//         if (!isPositionWinningRecurse(newGame)) {
//             return move
//         }
//     }

//     return null
// }

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms))
}

async function buildStateGraph(game) {
    const initialGame = game.makeGameCopy()
    const positionExploreStack = [initialGame]
    const visitedPositions = new Map([[initialGame.toUniqueStateString(), initialGame]])

    let roundIndex = 0
    while (positionExploreStack.length > 0) {
        roundIndex++

        const currGame = positionExploreStack.shift()
        currGame.children = []

        if (currGame.hasPlayer0Won() || currGame.hasPlayer1WonByGoingLeft()) {
            continue
        }

        for (const move of currGame.getLegalMoves()) {
            const newGame = currGame.makeGameCopy()
            newGame.makeMove(move[0], move[1])
            const newStateString = newGame.toUniqueStateString()

            if (!visitedPositions.has(newStateString)) {
                visitedPositions.set(newStateString, newGame)
                positionExploreStack.push(newGame)
            }
            currGame.children.push(visitedPositions.get(newStateString))
        }

        if (roundIndex % 100 === 0) {
            await sleep(0)
        }
    }

    return visitedPositions
}

async function buildWinGraph(game) {
    game ??= militaryGame

    const stateGraph = await buildStateGraph(game)
    const allGames = Array.from(stateGraph.values())

    // mark all positions that are winning for p0
    let markCount = 0
    for (const game of allGames) {
        game._mark = game.hasPlayer0Won()

        if (game._mark) {
            markCount++
            game._markIndex = 0
        } else {
            game._markIndex = Infinity
        }
    }

    // console.log(`marked ${markCount} initial games.`)

    // mark for each successor game until no new marks happen
    let roundCount = 0
    while (markCount > 0) {
        await sleep(0)

        markCount = 0
        roundCount++

        for (const game of allGames) {
            if (game._mark || game.hasPlayer1WonByGoingLeft()) {
                continue
            }

            if (game.activePlayerIndex === 0) {
                // mark if any child is marked
                let foundMarkedChild = false
                for (const child of game.children) {
                    if (child._mark) {
                        foundMarkedChild = true
                        break
                    }
                }

                if (foundMarkedChild) {
                    game._mark = true
                    game._markIndex = roundCount
                    markCount++
                }
            } else {
                // mark if all children are marked
                let foundUnmarkedChild = false
                for (const child of game.children) {
                    if (!child._mark) {
                        foundUnmarkedChild = true
                        break
                    }
                }

                if (!foundUnmarkedChild) {
                    game._mark = true
                    game._markIndex = roundCount
                    markCount++
                }
            }
        }

        // console.log(`marked ${markCount} many this round.`)
    }

    return stateGraph
}

function randomChoice(array) {
    return array[Math.floor(Math.random() * array.length)]
}

async function getGoodMove(game, playerIndex) {
    game ??= militaryGame
    playerIndex ??= game.activePlayerIndex

    if (game.isOver()) return null

    const stateGraph = await buildWinGraph(game)

    const legalMoves = game.getLegalMoves()
    const resultingPositions = legalMoves.map(move => {
        const newGame = game.makeGameCopy()
        newGame.makeMove(move[0], move[1])
        const stateString = newGame.toUniqueStateString()
        return stateGraph.get(stateString)
    })

    if (playerIndex === 0) {
        // in the first round, three moves are winning and its boring if it always chooses
        // the best move, so choose one randomly without leaving correctness
        if (game.turnCount === 0) {
            return randomChoice([[5, 6], [1, 6], [11, 6]])
        }

        // look for move which is closest to a winning move (markIndex=0), choose one randomly
        const minMarkIndex = Math.min(...resultingPositions.map(p => p._markIndex))
        const goodMoves = legalMoves.filter((_, i) => {
            return resultingPositions[i]._markIndex === minMarkIndex
        })
        console.log(`goodmovescore=${minMarkIndex}`)
        return randomChoice(goodMoves)
    } else {
        // check if we can win immediately, if so do it
        const winningMoves = legalMoves.filter((_, i) => {
            return resultingPositions[i].getWinner() === 1
        })
        if (winningMoves.length > 0) {
            return randomChoice(winningMoves)
        }

        // else look at "best" move
        const maxMarkIndex = Math.max(...resultingPositions.map(p => p._markIndex))
        const goodMoves = legalMoves.filter((_, i) => {
            return resultingPositions[i]._markIndex === maxMarkIndex
        })
        console.log(`goodmovescore=${maxMarkIndex}`)
        return randomChoice(goodMoves)
    }

    return null
}

gameCanvas.addEventListener("click", event => {
    const pos = canvasPosFromEvent(event)
    const newVertex = militaryGame.canvasPosToVertex(pos, gameCanvas)
    if (newVertex === null || militaryGame.activePlayerIndex === computerPlayerIndex) {
        return
    }

    const clickableVertices = militaryGame.getClickableVertices(selectedVertex)

    if (clickableVertices.has(newVertex)) {
        if (selectedVertex !== null) {
            militaryGame.makeMove(selectedVertex, newVertex)
            selectedVertex = null
        } else {
            selectedVertex = newVertex
        }
    } else {
        selectedVertex = null
    }

    // militaryGame.drawToCanvas(gameContext, selectedVertex)
})

let militaryGame = new MilitaryGame()

function restart() {
    militaryGame = new MilitaryGame()
    selectedVertex = null
}

function enemySelectKeyToIndex(key) {
    if (key === "p0") {
        return 0
    } else if (key === "p1") {
        return 1
    } else {
        return -1
    }
}

let computerPlayerIndex = enemySelectKeyToIndex(enemySelect.value)
let displayedLanguage = null

function updateSelectionLanguage() {
    const language = document.documentElement.lang.startsWith("de") ? "de" : "en"
    if (language === displayedLanguage) {
        return
    }

    displayedLanguage = language
    for (const option of enemySelect.options) {
        option.textContent = option.dataset[language]
    }
}

enemySelect.addEventListener("change", () => {
    computerPlayerIndex = enemySelectKeyToIndex(enemySelect.value)
    restart()
})

function updateInfoText(newText) {
    if (gameInfoOut.textContent != newText) {
        gameInfoOut.textContent = newText
    }

    if (newText.length === 0) {
        gameInfoOut.style.display = "none"
    } else {
        gameInfoOut.style.display = "block"
    }
}

let isBusyMakingAutomaticMove = false
async function makeAutomaticMoves() {
    if (isBusyMakingAutomaticMove) {
        return
    }

    isBusyMakingAutomaticMove = true
    updateSelectionLanguage()

    if (militaryGame.activePlayerIndex === computerPlayerIndex) {
        const beginComputeTime = performance.now()
        const winningMove = await getGoodMove()
        const timeDelta = performance.now() - beginComputeTime

        // always take at least 500ms to make computer move
        if (timeDelta < minComputerThinkMs) {
            await sleep(minComputerThinkMs - timeDelta)
        }

        if (winningMove !== null) {
            militaryGame.makeMove(...winningMove)
        }
    } else {
        const obviousVertex = getObviousSelectionForVertex()
        if (selectedVertex === null && obviousVertex !== null) {
            selectedVertex = obviousVertex
        }
    }

    const winner = militaryGame.getWinner()
    const isGerman = document.documentElement.lang.startsWith("de")
    if (winner === 0) {
        updateInfoText(isGerman ? "Spiel beendet: Violett hat gewonnen." : "Game is over: purple won.")
    } else if (winner === 1) {
        updateInfoText(isGerman ? "Spiel beendet: Grün hat gewonnen." : "Game is over: green won.")
    } else {
        updateInfoText("")
    }

    isBusyMakingAutomaticMove = false
}

function graphicsLoop() {
    militaryGame.drawToCanvas(gameContext, selectedVertex)
    makeAutomaticMoves()
    window.requestAnimationFrame(graphicsLoop)
}

graphicsLoop()
