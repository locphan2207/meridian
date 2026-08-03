import type { NewsItem } from '../types';

/**
 * Hand-written coverage for the three names the design models in full.
 * Everything else falls back to generateNews() in news.ts.
 */
export const NEWS: Record<string, NewsItem[]> = {
	"NVDA": [
		{
			"tag": "Earnings",
			"src": "Marketwire",
			"time": "32m",
			"move": 2.4,
			"rvol": "1.8×",
			"senti": "Bullish",
			"title": "Data-centre revenue guide lifted as hyperscaler orders extend into fiscal 2027",
			"snippet": "Management pointed to a multi-quarter backlog and said supply, not demand, remains the constraint.",
			"body": "The company raised its data-centre outlook for a third consecutive quarter, telling analysts that committed hyperscaler orders now extend into fiscal 2027 and that packaging capacity — not customer demand — remains the binding constraint. Gross margin guidance held in the mid-70s despite a richer mix of full-rack systems, which management attributed to yield improvements on the current generation.\n\nTwo of the four largest cloud buyers have signed multi-year capacity agreements, a shift from the quarter-to-quarter ordering pattern of prior cycles. Analysts on the call pressed for the revenue split between training and inference workloads; the company declined to break it out but said inference is now the faster-growing half.\n\nOptions markets had priced a 7.4% move into the print. The muted reaction suggests positioning was already long into the event, and dealers are likely to unwind hedges through the week."
		},
		{
			"tag": "Supply chain",
			"src": "Nikkei",
			"time": "1h 12m",
			"move": 1.1,
			"rvol": "1.2×",
			"senti": "Bullish",
			"title": "Foundry partner books additional advanced packaging capacity for Q4 ramp",
			"snippet": "The added lines would relieve the bottleneck flagged on the last earnings call.",
			"body": "A foundry partner has reportedly reserved additional advanced-packaging lines for the fourth quarter, a step that would relieve the bottleneck management flagged on the last earnings call. Equipment orders tied to the expansion were placed earlier this quarter, according to two suppliers.\n\nIf the capacity lands on schedule, sell-side models built on supply-constrained shipments look conservative for the January quarter. The read-through extends to memory suppliers, whose high-bandwidth allocations are tied to the same assembly steps."
		},
		{
			"tag": "Analyst",
			"src": "Street Notes",
			"time": "2h 40m",
			"move": 0.6,
			"rvol": "0.9×",
			"senti": "Bullish",
			"title": "Price target raised to $275 on sovereign AI pipeline, rating unchanged at Buy",
			"snippet": "The note models eleven national programmes contributing revenue by late 2027.",
			"body": "The firm raised its target to $275 from $240 while keeping its Buy rating, citing a sovereign-AI pipeline it now models at eleven national programmes contributing revenue by late 2027. The analyst characterises these as lower-volatility, government-funded deployments that smooth the hyperscaler capex cycle.\n\nThe note flags customer concentration as the primary risk: the top four buyers still account for a large majority of data-centre revenue, and any single deferral would be visible in a quarter."
		},
		{
			"tag": "Regulatory",
			"src": "Reuters",
			"time": "4h 05m",
			"move": -0.9,
			"rvol": "1.1×",
			"senti": "Bearish",
			"title": "Export licence review adds a quarter of uncertainty to two regional programmes",
			"snippet": "Officials describe the review as procedural; the company has not changed guidance.",
			"body": "A licence review covering two regional deployment programmes has extended timelines by roughly a quarter, according to people familiar with the process. Officials describe the review as procedural rather than a change in policy, and the company has not adjusted guidance.\n\nThe affected programmes represent a low single-digit share of the current backlog. The larger question for investors is whether the review sets a precedent for how quickly similar programmes clear in other jurisdictions."
		},
		{
			"tag": "Flow",
			"src": "Meridian Desk",
			"time": "5h 20m",
			"move": 0.3,
			"rvol": "1.4×",
			"senti": "Neutral",
			"title": "Unusual call activity clusters at the $200 strike for the September expiry",
			"snippet": "Roughly 41,000 contracts traded against open interest of 9,800.",
			"body": "Roughly 41,000 September $200 calls traded against prior open interest of 9,800, with most prints on the offer in blocks of 500 or more. Skew steepened by 1.8 volatility points on the call side.\n\nThe desk reads the flow as directional rather than a hedge, given the absence of matching put activity and the concentration in a single strike."
		}
	],
	"AAPL": [
		{
			"tag": "Product",
			"src": "Bloomberg",
			"time": "48m",
			"move": 0.7,
			"rvol": "1.1×",
			"senti": "Neutral",
			"title": "Autumn hardware event set for the second week of September, three device lines expected",
			"snippet": "Supply-chain checks point to an unchanged entry price on the base model.",
			"body": "The autumn hardware event is being scheduled for the second week of September, with three device lines expected to refresh. Supply-chain checks point to an unchanged entry price on the base model, which would preserve unit volumes but leave average selling prices dependent on mix.\n\nServices remains the margin story. The Street models mid-teens services growth for the December quarter; anything below that would pressure the multiple more than a hardware miss."
		},
		{
			"tag": "Analyst",
			"src": "Street Notes",
			"time": "3h 15m",
			"move": 0.2,
			"rvol": "0.8×",
			"senti": "Neutral",
			"title": "Downgrade to Hold on valuation as the upgrade cycle looks fully discounted",
			"snippet": "The analyst keeps estimates unchanged but sees limited room above $250.",
			"body": "The firm moved to Hold from Buy on valuation, leaving estimates unchanged while arguing the coming upgrade cycle is fully reflected at 34 times trailing earnings. The note sees limited room above $250 without an acceleration in services.\n\nIt is the third downgrade this quarter on the same argument, and consensus now sits closer to neutral than at any point in the past two years."
		},
		{
			"tag": "Regulatory",
			"src": "Reuters",
			"time": "6h 30m",
			"move": -0.4,
			"rvol": "1.0×",
			"senti": "Bearish",
			"title": "Store-commission remedy enters consultation in two additional jurisdictions",
			"snippet": "Analysts size the affected revenue in the low single digits as a share of services.",
			"body": "A commission remedy affecting third-party purchase flows has entered consultation in two additional jurisdictions. Analysts size the exposed revenue in the low single digits as a share of services, though the precedent matters more than the amount.\n\nThe company has said it will comply while appealing, a stance that historically extends the timeline by several quarters."
		},
		{
			"tag": "Buyback",
			"src": "Marketwire",
			"time": "8h 10m",
			"move": 0.5,
			"rvol": "0.9×",
			"senti": "Bullish",
			"title": "Repurchases ran above the trailing average in the June quarter",
			"snippet": "Share count fell for a twelfth consecutive quarter.",
			"body": "Repurchases in the June quarter ran above the trailing four-quarter average, and share count fell for a twelfth consecutive quarter. Free cash flow conversion held above 100% of net income.\n\nAt the current pace the existing authorisation is exhausted inside two years, which sets up a spring capital-return update."
		}
	],
	"TSLA": [
		{
			"tag": "Deliveries",
			"src": "Marketwire",
			"time": "26m",
			"move": 3.1,
			"rvol": "2.1×",
			"senti": "Bullish",
			"title": "Quarterly deliveries beat the consensus range on stronger Europe demand",
			"snippet": "Mix shifted toward the lower-priced trim, which will pressure automotive margin.",
			"body": "Deliveries came in above the top of the consensus range, driven by Europe, where a revised trim lineup landed better than expected. Mix shifted toward the lower-priced configuration, which will pressure automotive gross margin even as volumes beat.\n\nEnergy storage deployments set another record and now contribute a meaningful share of gross profit — the part of the story bulls argue is still under-modelled."
		},
		{
			"tag": "Autonomy",
			"src": "The Verge",
			"time": "2h 05m",
			"move": 1.4,
			"rvol": "1.5×",
			"senti": "Bullish",
			"title": "Supervised autonomy pilot expands to four additional metro areas",
			"snippet": "Fleet size roughly doubles; the safety-driver requirement stays in place.",
			"body": "The supervised autonomy pilot expands to four additional metro areas, roughly doubling fleet size while keeping the safety-driver requirement in place. Regulators in two of the new markets have asked for monthly incident reporting.\n\nThe economics remain a function of removing the operator. Until that happens, the programme is a cost centre that consumes engineering attention."
		},
		{
			"tag": "Analyst",
			"src": "Street Notes",
			"time": "5h 40m",
			"move": -1.2,
			"rvol": "1.2×",
			"senti": "Bearish",
			"title": "Sell rating reiterated with a $120 target on automotive margin compression",
			"snippet": "The note argues energy cannot offset a mid-single-digit automotive margin.",
			"body": "The firm reiterated its Sell rating and $120 target, arguing that energy gross profit cannot offset automotive margin compressing toward the mid single digits as incentives persist.\n\nThe dispersion in targets — $120 to $520 — is the widest of any megacap, which is itself the reason implied volatility stays elevated."
		},
		{
			"tag": "Flow",
			"src": "Meridian Desk",
			"time": "7h 15m",
			"move": 0.4,
			"rvol": "1.3×",
			"senti": "Neutral",
			"title": "Put/call ratio above 1.0 for a fifth session as hedges roll into September",
			"snippet": "Downside skew remains the steepest in the megacap complex.",
			"body": "The put/call ratio has held above 1.0 for a fifth session as September hedges roll forward. Downside skew remains the steepest in the megacap complex, with the 25-delta put trading nine volatility points over the equivalent call.\n\nThat structure caps realised upside on good news, since dealers sell into strength to stay hedged."
		}
	]
};
