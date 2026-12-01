// Daily: warn students inactive for >= 23 days via Telegram and purge accounts + all data after 30+ days.
export default defineTask({
  meta: { name: 'users:purge-inactive', description: 'Warn via Telegram and purge student accounts inactive for more than a month' },
  async run() {
    return { result: await purgeInactiveUsers() }
  }
})
