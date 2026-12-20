# SubnetScope

**IPv4 subnetting, visualised.** A subnet calculator, binary breakdown, subnet splitter and VLSM planner in one page. It runs entirely in the browser: no frameworks, no backend, and nothing you type leaves your machine.

**Live demo:** [subnetscope.vercel.app](https://subnetscope.vercel.app)

![SubnetScope calculator view](docs/screenshot.jpg)

## Features

### Calculator
- Accepts `10.0.0.5/22`, `10.0.0.5 255.255.252.0`, `10.0.0.5/255.255.252.0` or a bare address (classful prefix assumed)
- Network, broadcast, first/last usable host, usable and total host counts
- Subnet mask, wildcard mask, hex form and reverse DNS zone; click any value to copy it
- Detects address type: private (RFC 1918), CGNAT (RFC 6598), loopback, link-local, documentation, multicast, reserved or public
- Tells you whether the address you typed is a usable host, the network address or the broadcast address
- Handles the edge cases correctly: `/31` point-to-point links (RFC 3021), `/32` host routes and `/0`

### Binary breakdown
- All 32 bits of the IP, mask, network and broadcast, colour-coded as network bits or host bits
- A **prefix slider** moves the network/host boundary live, so you can watch every value change as you drag it

### Address map
- Shows where your subnet sits inside its parent block (for example, a `/27` inside its `/24`). Click any neighbouring block to jump to it.

### Show the working
- Walks through the bitwise `AND` (IP & mask = network) and `OR` (network | wildcard = broadcast) steps, the same maths a router runs on every packet

### Split
- Divides any network into equal subnets of a chosen prefix, with CSV export (up to 65,536 rows)

### VLSM planner
![VLSM planner](docs/vlsm.jpg)

- Enter subnets by name and hosts needed; each one gets the smallest block that fits
- Allocated largest-first so every block stays aligned on its own boundary
- Colour-coded usage bar, spare addresses per subnet, and the remaining free space as clean CIDR blocks
- Optional `/31` for 2-host point-to-point links, plus CSV export

Any calculator view can be shared by URL: `…/#172.16.5.130/27`

## How it works

Every IPv4 address is stored as an unsigned 32-bit integer. JavaScript's bitwise operators return *signed* 32-bit values, so results are normalised with `>>> 0`:

```js
const mask      = (0xFFFFFFFF << (32 - prefix)) >>> 0;
const network   = (ip & mask) >>> 0;
const wildcard  = (~mask) >>> 0;
const broadcast = (network | wildcard) >>> 0;
```

The VLSM planner rounds each requirement up to the nearest power of two (hosts + 2 for network and broadcast), sorts the blocks from largest to smallest, and allocates them back-to-back. Because each block is no bigger than the one before it, every block starts on a boundary it is aligned to, with no gaps and no overlaps. The space left over is turned into the smallest set of aligned CIDR blocks.

## Project structure

```
index.html            page markup
css/style.css         styles (dark theme, responsive)
js/subnet.js          pure subnetting logic, works in the browser and in Node
js/app.js             UI and rendering
tests/subnet.test.js  40 unit tests for the logic
```

The maths in `subnet.js` has no DOM code at all, so it can be tested on its own.

## Run it locally

No build step is needed. Open `index.html`, or serve the folder:

```bash
python3 -m http.server 8000
# then visit http://localhost:8000
```

## Tests

```bash
node tests/subnet.test.js
```

The tests cover parsing, mask validation, all 33 prefix lengths, `/31` and `/32`, unsigned high addresses, address-type ranges, splitting, range-to-CIDR decomposition and VLSM alignment. They run automatically on every push through GitHub Actions.

## Tech

HTML, CSS and vanilla JavaScript (ES2020). No dependencies.

## Author

**Manjil Khatiwada** · [github.com/Manjil100](https://github.com/Manjil100)

## Licence

[MIT](LICENSE)
