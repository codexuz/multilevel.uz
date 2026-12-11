// Every hour: tell teachers which students did not hand in homework that is now due.
export default defineTask({
  meta: { name: 'reminders:missed-work', description: 'Telegram to teachers: students who did not do homework that is due' },
  async run() {
    return { result: await sendMissedWorkReports() }
  }
})
