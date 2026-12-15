/** Commons file of the flag drawn beside a country on the share card, by the start of the country id. */
const FLAGS: Record<string, string> = {
  us: 'Flag of the United States.svg',
  cn: "Flag of the People's Republic of China.svg",
  jp: 'Flag of Japan.svg',
  de: 'Flag of Germany.svg',
  fr: 'Flag of France.svg',
  uk: 'Flag of the United Kingdom (3-5).svg',
  se: 'Flag of Sweden.svg',
  in: 'Flag of India.svg',
  br: 'Flag of Brazil.svg',
  ru: 'Flag of Russia.svg',
  sg: 'Flag of Singapore.svg',
  tw: 'Flag of the Republic of China.svg',
  kr: 'Flag of South Korea.svg',
  ch: 'Flag of Switzerland.svg',
  sa: 'Flag of Saudi Arabia.svg',
  ca: 'Flag of Canada (Pantone).svg',
  za: 'Flag of South Africa.svg',
};

/** Flag of a current-era country (`us-current` → the US flag), or undefined. */
export function flagFile(countryId: string): string | undefined {
  const [code, era] = countryId.split('-');
  return era === 'current' ? FLAGS[code] : undefined;
}
