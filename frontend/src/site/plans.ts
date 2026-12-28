/** Launch pricing in rupees, excluding GST. One place, used by the site and the business plan. */
export const plans = [
  { id: 'starter', name: 'Starter', monthly: 9_999, setup: 25_000, forWho: 'One sales team', includes: ['5 people', '2,000 companies', 'Daily call list, briefs and leads', 'Order files from Tally, Zoho or Excel'] },
  { id: 'growth', name: 'Growth', monthly: 29_999, setup: 75_000, forWho: 'Several teams or regions', includes: ['25 people', '20,000 companies', 'Everything in Starter', 'Scheduled order file imports', 'Manager and sales roles'] },
  { id: 'private', name: 'Private', monthly: 100_000, setup: 200_000, forWho: 'Your own servers', includes: ['Unlimited people', 'Runs inside your network', 'Everything in Growth', 'Custom data sources', 'Named support contact'] },
] as const
export const inr = (value: number) => `₹${Math.round(value).toLocaleString('en-IN')}`
