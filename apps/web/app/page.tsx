import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Wordmark } from "@/components/brand/Wordmark";
import { HedgeExplorer } from "@/components/landing/HedgeExplorer";
import { HeroBoard } from "@/components/landing/HeroBoard";
import { HeroWave } from "@/components/landing/HeroWave";
import { Reveal } from "@/components/motion/Reveal";
import { ThemeToggle } from "@/components/ThemeToggle";
import { FundingProvider } from "@/lib/client/funding";
import { fundingSnapshot } from "@/lib/server/funding";
import styles from "@/components/landing/Home.module.css";

// The hero shows Phoenix's live funding: render per request, never at build time.
export const dynamic = "force-dynamic";

/** A reveal's place in its group: it starts that many beats after the first. */
const at = (i: number) => ({ "--i": i }) as CSSProperties;

/** Beta defaults: 01 §1.2 and 03 §3.2. */
const TERMS: readonly [string, string][] = [
  ["Markets", "SOL first; BTC and ETH by configuration. Each market has its own pool"],
  ["Notional", "100 to 10,000 USDC per position"],
  ["Expiry", "Daily at 00:00 UTC, 1 to 31 days (24 to 744 hourly prints) away"],
  ["Margin", "Isolated per position: 2% initial, 1% maintenance"],
  [
    "Fees",
    "5 bps of notional to open and 5 bps to close early. None at expiry, settlement or claim",
  ],
  [
    "Liquidation",
    "A charge of up to 0.50% of notional: up to 0.25% (at most 50 USDC) to the liquidator, the rest to the pool",
  ],
  ["Cap on each print", "±0.04% per hour. A print beyond it counts as the cap"],
  ["Fee split", "80% to LPs, vesting over 24 hours; 20% to the protocol"],
  [
    "Pool deposits",
    "At least 10 USDC. Every deposit locks all of the wallet's shares for 24 hours",
  ],
  ["Collateral", "USDC only, in the wallet's own token account"],
];

/** 01 §1.5 "When the feed is late", "When a market is frozen", "Liquidation"; 03 §3.12. */
const GOES_WRONG: readonly [string, string][] = [
  [
    "This hour's print has not landed yet",
    "Normal for a few seconds after each hour. Open, deposit and remove margin wait. Close and withdraw are held; after a minute the app offers them at the worst-case rate, with the cost shown. Add margin, settle and claim work.",
  ],
  [
    "The feed stays late for 24 hours",
    "Anyone can freeze the market (after 48 hours when Phoenix itself paused it). Every position settles at the last applied print, later hours are cancelled for both sides, and LPs withdraw once all are settled.",
  ],
  [
    "Equity falls below maintenance margin",
    "Anyone can liquidate the position at the last applied print. The owner claims what remains and never owes more than the margin posted.",
  ],
  [
    "The pool cannot pay a gain in full",
    "The unpaid part is recorded on the position and paid first come from cash the pool receives later. New positions and deposits stop until it is paid.",
  ],
];

const FAQ: readonly [string, ReactNode][] = [
  [
    "What is a print?",
    "Phoenix settles funding on each perp market once an hour. That hourly rate, as a fraction of notional, is the print. A positive print means Phoenix longs paid shorts that hour.",
  ],
  [
    "Do I need a Phoenix position?",
    "No. A hedger opens the side that matches their perp; anyone else can open either side on their view of where funding goes.",
  ],
  [
    "What is the most I can lose?",
    "The margin you post, including any you add later, plus the opening fee. Margin is isolated per position. LP deposits carry their own risk: the pool takes the other side of every trade and can lose.",
  ],
  [
    "Who sets the rate?",
    "Nobody posts it. The program reads Phoenix's funding accumulator from Phoenix's own account on-chain, and anyone can send the sync that applies it. A guardian can pause a market; it cannot write a print.",
  ],
  [
    "Does PerpFunding touch my Phoenix account?",
    "Never. It never trades on Phoenix and never asks for any authority over your account. The Hedge screen only reads your positions to propose a matching size.",
  ],
  [
    "What does an LP receive, and risk?",
    "LPs receive 80% of fees and the spread, and carry the pool's gains and losses on its net position against traders. Deposits can lose value, and no return is projected.",
  ],
  [
    "Which markets are planned?",
    "SOL first, then BTC and ETH. HYPE appears as Phoenix data only and is not a planned market.",
  ],
  [
    "Can I use it today?",
    <>
      Not with real money. The program, the pool and the app are built and in review, and run on a
      local test network. A public test network with test USDC comes next. See the{" "}
      <Link href="/docs/test-network">test network guide</Link>.
    </>,
  ],
];

/** The terms a reader looks for first, as figures. The full list follows (TERMS). */
const KEY_TERMS: readonly [string, string][] = [
  ["2%", "Initial margin, isolated per position"],
  ["5 bps", "To open or close early. None at expiry"],
  ["±0.04%", "Cap on each hourly print"],
  ["1–31", "Days to expiry, daily at 00:00 UTC"],
  ["100–10k", "USDC notional per position"],
  ["80/20", "Fees to LPs / to the protocol"],
];

const STEPS: readonly [string, string, string][] = [
  [
    "Phoenix",
    "Funding settles hourly",
    "Each perp market pays funding between longs and shorts once an hour: the print.",
  ],
  [
    "The program",
    "Reads the print on-chain",
    "From Phoenix's own account, capped at ±0.04% per hour. Anyone can send the sync.",
  ],
  [
    "Your position",
    "Print swapped for fixed",
    "Each hour you receive or pay the print, and pay or receive the rate you locked.",
  ],
  [
    "The pool",
    "Takes the other side",
    "LPs' USDC backs every position and quotes the fixed rate from its curve.",
  ],
];

export default async function Landing() {
  const snapshot = await fundingSnapshot();
  const sol = snapshot.markets.find((m) => m.symbol === "SOL");

  return (
    <FundingProvider initial={snapshot}>
      <div className={styles.page}>
        <Reveal />
        <a className={styles.skip} href="#main">
          Skip to content
        </a>
        <header className={styles.top}>
          <div className={`${styles.wrap} ${styles.topIn}`}>
            <Wordmark href="/" />
            <nav className={styles.topNav} aria-label="Sections">
              <a href="#how">How it works</a>
              <a href="#example">Example</a>
              <a href="#terms">Terms</a>
              <a href="#safety">Safety</a>
              <a href="#faq">FAQ</a>
              <Link href="/docs">Docs</Link>
            </nav>
            <div className={styles.topActions}>
              <ThemeToggle />
              <Link className={`${styles.btn} ${styles.primary}`} href="/app">
                Open app
              </Link>
            </div>
          </div>
        </header>

        <main id="main">
          <section className={styles.hero}>
            <div className={styles.heroBg} aria-hidden="true">
              <div className={styles.grid} />
              <div className={styles.glow} />
              {sol?.ok ? <HeroWave prints={sol.recent} /> : null}
            </div>
            <div className={`${styles.wrap} ${styles.heroIn}`}>
              <div className={styles.heroCopy}>
                <p className={`${styles.pill} ${styles.rise}`} style={at(0)}>
                  <i className="live-dot" aria-hidden="true" />
                  In development · not audited
                  <span className={styles.pillMore}>· public test network next</span>
                </p>
                <h1 className={`${styles.display} ${styles.rise}`} style={at(1)}>
                  Fix your <span className={styles.mark}>funding</span>.
                </h1>
                <p className={`${styles.lead} ${styles.rise}`} style={at(2)}>
                  Swap the hourly funding of a Phoenix perpetual for a fixed rate, until a date you
                  choose. Settled in USDC on Solana. Hedge a perp you hold, or trade your view on
                  where funding goes next.
                </p>
                <div className={`${styles.ctas} ${styles.rise}`} style={at(3)}>
                  <Link className={`${styles.btn} ${styles.primary} ${styles.lg}`} href="/app">
                    Open the app <span aria-hidden="true">→</span>
                  </Link>
                  <a className={`${styles.btn} ${styles.secondary} ${styles.lg}`} href="#example">
                    See a hedge
                  </a>
                </div>
                <dl className={`${styles.facts} ${styles.rise}`} style={at(4)}>
                  <div>
                    <dt>Rate source</dt>
                    <dd>Phoenix&apos;s account, on-chain</dd>
                  </div>
                  <div>
                    <dt>Expiries</dt>
                    <dd>1 to 31 days</dd>
                  </div>
                  <div>
                    <dt>Size</dt>
                    <dd>100 to 10,000 USDC</dd>
                  </div>
                </dl>
              </div>
              <div className={`${styles.heroBoard} ${styles.rise}`} style={at(2)}>
                <HeroBoard />
              </div>
            </div>
          </section>

          <section className={styles.sec} id="how">
            <div className={styles.wrap}>
              <header className={styles.secHead}>
                <p className={styles.kicker} data-reveal="">
                  How it works
                </p>
                <h2 className={styles.h2} data-reveal="" style={at(1)}>
                  Floating in. Fixed out.
                </h2>
                <p className={styles.secLead} data-reveal="" style={at(2)}>
                  Every position swaps Phoenix&apos;s hourly print for a fixed hourly rate, with a
                  USDC pool on the other side. Nothing about your Phoenix account changes.
                </p>
              </header>

              <ol className={styles.flow}>
                {STEPS.map(([who, title, body], i) => (
                  <li key={who} data-reveal="" style={at(i)}>
                    <span className={styles.flowN}>{String(i + 1).padStart(2, "0")}</span>
                    <span className={styles.flowWho}>{who}</span>
                    <strong>{title}</strong>
                    <p>{body}</p>
                  </li>
                ))}
              </ol>

              <div className={styles.sides}>
                <article className={styles.side} data-reveal="">
                  <header>
                    <span className="up" aria-hidden="true">
                      ▲
                    </span>
                    <h3>Long Floating</h3>
                  </header>
                  <p>
                    <b>Each hour:</b> receive the print, pay the fixed rate.
                  </p>
                  <p>
                    <b>Gains when</b> prints run above the fixed rate.
                  </p>
                  <p className={styles.sideFor}>Matches a long Phoenix perp.</p>
                </article>
                <article className={styles.side} data-reveal="" style={at(1)}>
                  <header>
                    <span className="down" aria-hidden="true">
                      ▼
                    </span>
                    <h3>Short Floating</h3>
                  </header>
                  <p>
                    <b>Each hour:</b> pay the print, receive the fixed rate.
                  </p>
                  <p>
                    <b>Gains when</b> prints run below the fixed rate.
                  </p>
                  <p className={styles.sideFor}>Matches a short Phoenix perp.</p>
                </article>
                <ol className={styles.steps} data-reveal="" style={at(2)}>
                  <li>
                    <b>Pick</b> a market, a side, a USDC notional and an expiry at 00:00 UTC.
                  </li>
                  <li>
                    <b>Sign once.</b> Post 2% margin and a 5 bps fee. The program refuses a worse
                    quote than the one you saw.
                  </li>
                  <li>
                    <b>Hold.</b> Every applied print moves your result, from the hour in progress.
                  </li>
                  <li>
                    <b>Settle and claim</b> at expiry with no fee, or close early at the pool&apos;s
                    quote, minus 5 bps.
                  </li>
                </ol>
              </div>
            </div>
          </section>

          <section className={`${styles.sec} ${styles.alt}`} id="example">
            <div className={styles.wrap}>
              <header className={styles.secHead}>
                <p className={styles.kicker} data-reveal="">
                  The example
                </p>
                <h2 className={styles.h2} data-reveal="" style={at(1)}>
                  Flip the switch. Watch the swings go flat.
                </h2>
                <p className={styles.secLead} data-reveal="" style={at(2)}>
                  What a Phoenix perp really paid in funding each hour last week, and what it pays
                  with a swap of the same size beside it.
                </p>
              </header>
              <div data-reveal="" style={at(3)}>
                <HedgeExplorer />
              </div>
            </div>
          </section>

          <section className={styles.sec} id="who">
            <div className={styles.wrap}>
              <header className={styles.secHead}>
                <p className={styles.kicker} data-reveal="">
                  Who it is for
                </p>
                <h2 className={styles.h2} data-reveal="" style={at(1)}>
                  One market, three ways in.
                </h2>
              </header>
              <dl className={styles.who}>
                <div data-reveal="">
                  <dt>Hedgers</dt>
                  <dd>
                    Hold a Phoenix perp and want its funding close to a known rate until a date. The
                    Hedge screen reads your Phoenix positions and proposes the size.
                  </dd>
                </div>
                <div data-reveal="" style={at(1)}>
                  <dt>Traders</dt>
                  <dd>
                    No perp needed. Long Floating if you expect funding above the quoted fixed rate,
                    Short Floating if below. Loss is limited to your margin plus the opening fee.
                  </dd>
                </div>
                <div data-reveal="" style={at(2)}>
                  <dt>Liquidity providers</dt>
                  <dd>
                    Deposit USDC into one market&apos;s pool, which takes the other side of every
                    position. LPs receive 80% of fees and the spread and carry the pool&apos;s gains
                    and losses. Deposits can lose value.
                  </dd>
                </div>
              </dl>
            </div>
          </section>

          <section className={`${styles.sec} ${styles.alt}`} id="terms">
            <div className={styles.wrap}>
              <header className={styles.secHead}>
                <p className={styles.kicker} data-reveal="">
                  Terms
                </p>
                <h2 className={styles.h2} data-reveal="" style={at(1)}>
                  The beta defaults, in figures.
                </h2>
                <p className={styles.secLead} data-reveal="" style={at(2)}>
                  From the specification; parameters can change before launch. Every market starts
                  permissioned: only wallets holding a permit can trade or deposit.
                </p>
              </header>
              <ul className={styles.figures}>
                {KEY_TERMS.map(([fig, text], i) => (
                  <li key={fig} data-reveal="" style={at(i)}>
                    <b>{fig}</b>
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
              <details className={styles.allTerms} data-reveal="">
                <summary>All terms</summary>
                <dl>
                  {TERMS.map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            </div>
          </section>

          <section className={styles.sec} id="safety">
            <div className={styles.wrap}>
              <header className={styles.secHead}>
                <p className={styles.kicker} data-reveal="">
                  Safety
                </p>
                <h2 className={styles.h2} data-reveal="" style={at(1)}>
                  Nobody posts the rate.
                </h2>
                <p className={styles.secLead} data-reveal="" style={at(2)}>
                  The rate comes from Phoenix&apos;s own settlement data, every rule is in the
                  program, and each failure has a defined path.
                </p>
              </header>
              <div className={styles.split}>
                <div data-reveal="">
                  <pre className={styles.code}>
                    <code>
                      <span className={styles.codeDim}>
                        {"// each hour, from Phoenix's account\n"}
                      </span>
                      {"raw   = Δ cumulative_funding × WAD\n"}
                      {"        ÷ (mark_ticks × tick_size)\n\n"}
                      {"print = clamp(raw, ±cap)\n"}
                      {"index += print"}
                    </code>
                  </pre>
                  <ul className={styles.ticks}>
                    <li>Read from Phoenix&apos;s perp asset map, not from an API or an oracle.</li>
                    <li>
                      Account owner, market, timestamps, mark freshness and bounds are checked
                      before a print is accepted.
                    </li>
                    <li>Several missed hours are split into hourly prints, each capped.</li>
                    <li>
                      The keeper only sends the sync. It cannot choose the rate, and neither can the
                      team.
                    </li>
                  </ul>
                </div>
                <div data-reveal="" style={at(1)}>
                  <h3 className={styles.h3}>When something goes wrong</h3>
                  <div className={styles.acc}>
                    {GOES_WRONG.map(([k, v]) => (
                      <details key={k}>
                        <summary>{k}</summary>
                        <p>{v}</p>
                      </details>
                    ))}
                  </div>
                  <Link className={styles.textLink} href="/docs/late-hour">
                    When the feed is late <span aria-hidden="true">→</span>
                  </Link>
                </div>
              </div>
            </div>
          </section>

          <section className={`${styles.sec} ${styles.alt}`} id="risks">
            <div className={styles.wrap}>
              <header className={styles.secHead}>
                <p className={styles.kicker} data-reveal="">
                  Read before you use it
                </p>
                <h2 className={styles.h2} data-reveal="" style={at(1)}>
                  Four things that are always true.
                </h2>
              </header>
              <ol className={styles.risks}>
                <li data-reveal="">
                  <b>It is not a guaranteed hedge.</b> A position offsets the funding of a perp only
                  approximately. The swap&apos;s notional is fixed in USDC while a perp&apos;s
                  notional moves with price; the protocol caps each print at ±0.04% per hour while
                  Phoenix&apos;s own cap is higher; the print uses Phoenix&apos;s mark price at the
                  moment of sync, not at the moment of settlement; and fees are charged on open and
                  on early close.
                </li>
                <li data-reveal="" style={at(1)}>
                  <b>It does not hedge price.</b> Only the funding component of a perp is affected.
                </li>
                <li data-reveal="" style={at(2)}>
                  <b>LP deposits are at risk.</b> The pool takes the other side of every trade and
                  can lose. No projected return is shown.
                </li>
                <li data-reveal="" style={at(3)}>
                  <b>A new position earns the print of the hour in progress.</b> A position opened
                  at 10:59 UTC earns the whole 11:00 print.
                </li>
              </ol>
            </div>
          </section>

          <section className={`${styles.sec} ${styles.alt}`} id="faq">
            <div className={`${styles.wrap} ${styles.split}`}>
              <header className={styles.secHeadStack}>
                <p className={styles.kicker} data-reveal="">
                  Questions
                </p>
                <h2 className={styles.h2} data-reveal="" style={at(1)}>
                  Asked and answered.
                </h2>
                <p className={styles.secLead} data-reveal="" style={at(2)}>
                  The full rules are in the <Link href="/docs">docs</Link>.
                </p>
              </header>
              <div className={styles.acc} data-reveal="">
                {FAQ.map(([q, a]) => (
                  <details key={q}>
                    <summary>{q}</summary>
                    <p>{a}</p>
                  </details>
                ))}
              </div>
            </div>
          </section>

          <section className={styles.final}>
            <div className={`${styles.wrap} ${styles.finalIn}`}>
              <h2 className={styles.finalTitle} data-reveal="">
                Phoenix funding, hour by hour, <span className={styles.mark}>in one place</span>.
              </h2>
              <p className={styles.secLead} data-reveal="" style={at(1)}>
                Live prints, means and indicative quotes for SOL, BTC and ETH, and a Hedge screen
                that reads any Phoenix account.
              </p>
              <div className={styles.ctas} data-reveal="" style={at(2)}>
                <Link className={`${styles.btn} ${styles.primary} ${styles.lg}`} href="/app">
                  Open the app <span aria-hidden="true">→</span>
                </Link>
                <Link
                  className={`${styles.btn} ${styles.secondary} ${styles.lg}`}
                  href="/app/hedge"
                >
                  Check a Phoenix account
                </Link>
              </div>
            </div>
          </section>
        </main>

        <footer className={styles.foot}>
          <div className={`${styles.wrap} ${styles.footIn}`}>
            <div className={styles.footBrand}>
              <Wordmark href="/" size={22} />
              <p>
                A funding-rate market built on Phoenix Perpetuals, on Solana. Not affiliated with
                Phoenix or Ellipsis Labs.
              </p>
            </div>
            <nav className={styles.footNav} aria-label="Footer">
              <div>
                <b>Product</b>
                <Link href="/app">Markets</Link>
                <Link href="/app/trade">Trade</Link>
                <Link href="/app/pool">Pool</Link>
                <Link href="/app/hedge">Hedge</Link>
              </div>
              <div>
                <b>Learn</b>
                <Link href="/docs">Docs</Link>
                <Link href="/docs/swap">The swap</Link>
                <Link href="/docs/margin">Margin and liquidation</Link>
                <Link href="/docs/pool">The pool</Link>
              </div>
            </nav>
          </div>
          <div className={styles.wrap}>
            <p className={styles.fine}>
              PerpFunding is in development and not available with real money. Nothing on this page
              is an offer or financial advice. A funding swap is not a guaranteed hedge and does not
              hedge price. LP deposits are at risk. Live figures are Phoenix&apos;s published
              funding, read from its public API; the hedge example is arithmetic on those figures,
              not a quote.
            </p>
            <p className={styles.credit}>
              <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener noreferrer">
                Data powered by CoinGecko
              </a>
            </p>
          </div>
        </footer>
      </div>
    </FundingProvider>
  );
}
