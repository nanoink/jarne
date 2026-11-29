export function workProspectLead(work, id) {
  return {
    id,
    name: work.name,
    company: work.company,
    contact: work.contact,
    value: work.value,
    date: work.date,
    stage: 'Prospecção',
    workDetails: {
      location: work.location,
      sourceUrl: work.sourceUrl,
      notes: work.notes,
    },
  };
}
