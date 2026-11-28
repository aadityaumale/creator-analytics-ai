// Group scores: pooled CTR and average % viewed per group, compared with
// the channel average. The numbers come only from the YouTube data.
// Claude's labels only decide which group each video belongs to.

const LOW_CONFIDENCE_MIN_VIDEOS = 3;
const DRIVEN_BY_ONE_SHARE = 0.5; // more than half of a group's impressions

// Pooled numbers for a list of videos.
// CTR is weighted by impressions; average % viewed is weighted by views.
// A video with a missing value is left out of that one number only.
function pooledStats(videos) {
  let impressions = 0;
  let largestImpressions = 0;
  let ctrImpressions = 0;
  let ctrTotal = 0;
  let viewedViews = 0;
  let viewedTotal = 0;

  for (const video of videos) {
    const videoImpressions = video.impressions ?? 0;
    impressions += videoImpressions;
    largestImpressions = Math.max(largestImpressions, videoImpressions);

    if (videoImpressions > 0 && video.ctr !== null) {
      ctrImpressions += videoImpressions;
      ctrTotal += videoImpressions * video.ctr;
    }
    if (video.views > 0 && video.avgPercentViewed !== null) {
      viewedViews += video.views;
      viewedTotal += video.views * video.avgPercentViewed;
    }
  }

  const topShare = impressions > 0 ? largestImpressions / impressions : null;
  return {
    count: videos.length,
    impressions,
    ctr: ctrImpressions > 0 ? ctrTotal / ctrImpressions : null,
    avgPercentViewed: viewedViews > 0 ? viewedTotal / viewedViews : null,
    topShare,
    lowConfidence: videos.length < LOW_CONFIDENCE_MIN_VIDEOS,
    drivenByOne: topShare !== null && topShare > DRIVEN_BY_ONE_SHARE,
  };
}

// How much bigger or smaller a value is than the channel's, in percent.
// For example, a CTR of 6% against a channel CTR of 5% is +20.
function relativeDifference(value, channelValue) {
  if (value === null || channelValue === null || channelValue === 0) return null;
  return ((value - channelValue) / channelValue) * 100;
}

// videos: videos at or above the impression floor, each with its labels
// (a label is null if the video isn't labeled yet).
// groupKey: "title_theme", "hook_type" or "category".
function buildScores(videos, groupKey) {
  const channel = pooledStats(videos.filter((video) => video[groupKey] !== null));

  const groupedVideos = new Map();
  for (const video of videos) {
    const value = video[groupKey]; // null means "unlabeled"
    if (!groupedVideos.has(value)) groupedVideos.set(value, []);
    groupedVideos.get(value).push(video);
  }

  const groups = [...groupedVideos].map(([value, groupVideos]) => {
    const stats = pooledStats(groupVideos);
    return {
      value,
      ...stats,
      ctrVsChannel: relativeDifference(stats.ctr, channel.ctr),
      viewedVsChannel: relativeDifference(stats.avgPercentViewed, channel.avgPercentViewed),
    };
  });

  // Highest CTR difference first; "unlabeled" always last.
  groups.sort((a, b) => {
    if ((a.value === null) !== (b.value === null)) return a.value === null ? 1 : -1;
    const x = a.ctrVsChannel ?? -Infinity;
    const y = b.ctrVsChannel ?? -Infinity;
    return y - x || b.count - a.count;
  });

  return { channel, groups };
}
