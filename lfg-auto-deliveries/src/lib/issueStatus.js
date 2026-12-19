// An issue record can be saved independently of the card status.
// Only claim a status change when the authorized update returns the issue row.
export async function markReportedDelivery(db, delivery) {
  if (delivery.delivered_at || delivery.status === 'issue') return { ok: true }
  try {
    const { data, error } = await db.from('deliveries')
      .update({ status: 'issue', prev_status: delivery.status })
      .eq('id', delivery.id).eq('status', delivery.status).select('*').single()
    if (!error && data?.id === delivery.id && data.status === 'issue') return { ok: true, delivery: data }
  } catch {
    // The report did save. Do not invite a duplicate submission.
  }
  return { ok: false }
}
