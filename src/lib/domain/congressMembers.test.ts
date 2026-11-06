import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  matchHouseFiler,
  matchSenateFiler,
  nameWords,
  parseHouseMembers,
  parseSenators,
  portraitsOf,
  type SenateRoster,
} from "./congressMembers";

/**
 * The member lists and the matcher, against real answers.
 *
 * `fixtures/congressMembers/` holds the Clerk's `MemberData.xml` as published
 * on 1 October 2026 and the Senate's `senators_cfm.xml` as read on 1 November,
 * trimmed to the seats and states the cases below need (committee assignments
 * and office details cut); the House index rows are unedited PTR lines from
 * the Clerk's 2025 and 2026 `FD.txt`; the portrait answer is the Wikidata
 * query's own rows for five IDs. The one invented roster, two senators of one
 * state with one last name, is marked as such.
 */

const fixture = (name: string) =>
  readFileSync(
    new URL(`./fixtures/congressMembers/${name}`, import.meta.url),
    "utf8",
  );

const house = parseHouseMembers(fixture("MemberData-2026-10-01.xml"));
const senate = parseSenators(fixture("senators-2026-11-01.xml"));

/** The index's PTR rows, keyed `Last|StateDst|Suffix`. */
const index = new Map(
  fixture("house-ptr-index-2025-26.tsv")
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => line.split("\t"))
    .map(([, last, first, suffix, , seat]) => [
      `${last}|${seat}|${suffix}`,
      { last, first, seat },
    ]),
);
const filed = (key: string) => {
  const row = index.get(key);
  if (!row) throw new Error(`no index row ${key}`);
  return matchHouseFiler(house, row);
};

describe("the House list", () => {
  it("reads every seat, members and vacancies", () => {
    expect(house.members).toHaveLength(18);
    expect(house.vacant).toEqual(["FL20"]);
    expect(house.published).toBe("2026-10-01");
  });

  it("normalises a member to the one shape", () => {
    expect(
      house.members.find((e) => e.member.id === "P000197")?.member,
    ).toEqual({
      id: "P000197",
      name: "Nancy Pelosi",
      party: "D",
      chamber: "house",
      state: "CA",
      district: 11,
      current: true,
    });
  });

  it("has no district for an at-large seat or a delegate", () => {
    const begich = house.members.find((e) => e.seat === "AK00")!.member;
    expect(begich.name).toBe("Nicholas J. Begich III");
    expect("district" in begich).toBe(false);
    const norton = house.members.find((e) => e.seat === "DC00")!.member;
    expect(norton.state).toBe("DC");
    expect("district" in norton).toBe(false);
  });

  it("keeps the accent the Clerk writes", () => {
    expect(house.members.find((e) => e.seat === "CA38")?.last).toBe("Sánchez");
  });

  it("leaves out a row whose party or ID it cannot read, and anything that is not a member", () => {
    const xml = `<MemberData><members>
			<member><statedistrict>ZZ01</statedistrict><member-info><bioguideID>Z000001</bioguideID><lastname>Odd</lastname><party>L</party></member-info></member>
			<member><statedistrict>ZZ02</statedistrict><member-info><bioguideID>bad</bioguideID><lastname>Odd</lastname><party>D</party></member-info></member>
		</members></MemberData>`;
    expect(parseHouseMembers(xml)).toEqual({ members: [], vacant: [] });
  });
});

describe("the Senate list", () => {
  it("reads every row", () => {
    expect(senate.members).toHaveLength(18);
    expect(
      senate.members.every(
        (e) => e.member.chamber === "senate" && !("district" in e.member),
      ),
    ).toBe(true);
  });

  it("moves a suffix written into the first name to the end", () => {
    const king = senate.members.find((e) => e.member.id === "K000383")!;
    expect(king.member.name).toBe("Angus S. King Jr.");
    expect(king.member.party).toBe("I");
    expect(king.first).toBe("Angus S.");
  });
});

describe("names", () => {
  it("drops accents, case, punctuation and suffixes, and treats a hyphen as a space", () => {
    expect(nameWords("Sánchez")).toEqual(["sanchez"]);
    expect(nameWords("Diaz-Balart")).toEqual(["diaz", "balart"]);
    expect(nameWords("Beyer Jr")).toEqual(["beyer"]);
    expect(nameWords('Charles J. "Chuck"')).toEqual(["charles", "j", "chuck"]);
  });
});

describe("a House filing, from the index", () => {
  it("matches on seat and last name", () => {
    expect(filed("Pelosi|CA11|")).toBe("P000197");
    expect(filed("Wasserman Schultz|FL25|")).toBe("W000797");
    expect(filed("Gonzalez|TX34|")).toBe("G000581");
  });

  it("matches an at-large seat and a delegate on 00", () => {
    expect(filed("Begich|AK00|III")).toBe("B001323");
    expect(filed("Norton|DC00|")).toBe("N000147");
  });

  it("ignores a suffix, filed or not, with a full stop or without", () => {
    expect(filed("Beyer|VA08|Jr")).toBe("B001292");
    expect(filed("Collins|GA10|")).toBe("C001129");
    expect(filed("Collins|GA10|Jr")).toBe("C001129");
    expect(filed("McGuire|VA05|")).toBe("M001239");
    expect(filed("McGuire|VA05|III")).toBe("M001239");
    expect(filed("Yakym|IN02|III")).toBe("Y000067");
  });

  it("matches without the accent the Clerk writes", () => {
    expect(filed("Sanchez|CA38|")).toBe("S001156");
  });

  it("matches a compound name filed in part, when the first names agree", () => {
    expect(filed("Delaney|MD06|")).toBe("M001232");
    expect(
      matchHouseFiler(house, { last: "Delaney", first: "John", seat: "MD06" }),
    ).toBeUndefined();
  });

  it("tells two members who share a last name apart by seat", () => {
    expect(filed("Miller|WV01|")).toBe("M001205");
    expect(filed("Miller|OH07|")).toBe("M001222");
    expect(
      matchHouseFiler(house, { last: "Miller", first: "Max", seat: "WV01" }),
    ).toBe("M001205");
  });

  it("gives a renumbered seat to the one member of that state whose names both agree", () => {
    // McCormick files from GA06; the Clerk lists him in GA07, and GA06 is McBath's.
    expect(filed("McCormick|GA06|")).toBe("M001218");
    expect(
      matchHouseFiler(house, { last: "McCormick", first: "Pat", seat: "GA06" }),
    ).toBeUndefined();
  });

  it("gives a seat to its current holder only", () => {
    expect(filed("Van Epps|TN07|")).toBe("V000139");
    // Mark Green held TN07 until July 2025.
    expect(filed("Green|TN07|")).toBeUndefined();
  });

  it("leaves a former member unmatched", () => {
    expect(filed("Manning|NC06|")).toBeUndefined();
  });

  it("leaves a vacant seat, an unknown name and a malformed seat unmatched", () => {
    expect(
      matchHouseFiler(house, {
        last: "Cherfilus-McCormick",
        first: "Sheila",
        seat: "FL20",
      }),
    ).toBeUndefined();
    expect(filed("James|MI10|")).toBe("J000307");
    expect(
      matchHouseFiler(house, { last: "James", first: "John", seat: "MI1" }),
    ).toBeUndefined();
    expect(
      matchHouseFiler(house, { last: "Nobody", seat: "CA11" }),
    ).toBeUndefined();
  });
});

describe("a Senate filing", () => {
  it("matches on state and last name, through accents and compound names", () => {
    expect(
      matchSenateFiler(senate, {
        last: "Lujan",
        first: "Ben Ray",
        state: "NM",
      }),
    ).toBe("L000570");
    expect(
      matchSenateFiler(senate, {
        last: "Cortez Masto",
        first: "Catherine",
        state: "NV",
      }),
    ).toBe("C001113");
    expect(
      matchSenateFiler(senate, {
        last: "Van Hollen",
        first: "Chris",
        state: "MD",
      }),
    ).toBe("V000128");
    expect(
      matchSenateFiler(senate, {
        last: "Hyde-Smith",
        first: "Cindy",
        state: "MS",
      }),
    ).toBe("H001079");
    expect(
      matchSenateFiler(senate, {
        last: "King",
        first: "Angus S Jr",
        state: "ME",
      }),
    ).toBe("K000383");
  });

  it("tells two senators named Scott apart by state", () => {
    expect(
      matchSenateFiler(senate, { last: "Scott", first: "Rick", state: "FL" }),
    ).toBe("S001217");
    expect(
      matchSenateFiler(senate, { last: "Scott", first: "Tim", state: "SC" }),
    ).toBe("S001184");
    expect(
      matchSenateFiler(senate, { last: "Scott", first: "Tim", state: "LA" }),
    ).toBeUndefined();
  });

  it("names no one when two senators of one state share the last name", () => {
    // Invented: no state has this today.
    const twins: SenateRoster = {
      members: ["X000001", "X000002"].map((id) => ({
        member: {
          id,
          name: "Pat Smith",
          party: "D",
          chamber: "senate",
          state: "ZZ",
          current: true,
        },
        last: "Smith",
        first: "Pat",
      })),
    };
    expect(
      matchSenateFiler(twins, { last: "Smith", first: "Pat", state: "ZZ" }),
    ).toBeUndefined();
  });
});

describe("portraits", () => {
  const portraits = portraitsOf(
    JSON.parse(fixture("portraits-2026-11-01.json")),
    "2026-11-01",
  );

  it("takes the only image", () => {
    expect(portraits.get("P000197")?.file).toBe(
      "Official photo of Speaker Nancy Pelosi in 2019.jpg",
    );
    expect(portraits.get("B001323")?.page).toMatch(
      /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/,
    );
  });

  it("takes the preferred image over a normal one", () => {
    expect(portraits.get("W000832")?.file).toBe(
      "Aisha Wahab, official portrait - 2026.jpg",
    );
  });

  it("has none when several normal-rank images say nothing about which", () => {
    expect(portraits.has("J000305")).toBe(false);
    expect(portraits.has("L000597")).toBe(false);
  });

  it("has none when two entities claim one bioguide ID", () => {
    const row = (c: string, file: string) => ({
      bio: { type: "literal", value: "P000197" },
      c: { type: "uri", value: `http://www.wikidata.org/entity/${c}` },
      st: {
        type: "uri",
        value: `http://www.wikidata.org/entity/statement/${c}-1`,
      },
      prop: { type: "uri", value: "http://www.wikidata.org/entity/P18" },
      v: {
        type: "uri",
        value: `http://commons.wikimedia.org/wiki/Special:FilePath/${file}`,
      },
      rank: { type: "uri", value: "http://wikiba.se/ontology#NormalRank" },
    });
    const twice = portraitsOf(
      { results: { bindings: [row("Q1", "A.jpg"), row("Q2", "B.jpg")] } },
      "2026-11-01",
    );
    expect(twice.size).toBe(0);
  });
});
