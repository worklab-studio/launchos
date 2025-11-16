import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getDomain } from "https://esm.sh/tldts@6";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface FetchParams {
  date: string;
  days: number;
  limit: number;
}

interface Post {
  name: string;
  tagline: string;
  website: string | null;
  productLinks: Array<{ type: string; url: string }>;
}

const GRAPHQL_URL = "https://api.producthunt.com/v2/api/graphql";
const OAUTH_URL = "https://api.producthunt.com/v2/oauth/token";

async function getAccessToken(apiKey: string, apiSecret: string): Promise<string> {
  console.log('Fetching OAuth access token...');
  
  const response = await fetch(OAUTH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_id: apiKey,
      client_secret: apiSecret,
      grant_type: "client_credentials",
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`OAuth token request failed: ${response.status} ${response.statusText} - ${errorText}`);
  }

  const data = await response.json();
  console.log('Successfully obtained access token');
  return data.access_token;
}

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchPostsForDay(token: string, date: Date, limit: number): Promise<Post[]> {
  // Use UTC methods to avoid timezone issues
  const startOfDay = new Date(date);
  startOfDay.setUTCHours(0, 0, 0, 0);
  
  const endOfDay = new Date(date);
  endOfDay.setUTCHours(23, 59, 59, 999);

  const query = `
    query PostsByDay($after: String, $postedAfter: DateTime!, $postedBefore: DateTime!) {
      posts(after: $after, postedAfter: $postedAfter, postedBefore: $postedBefore, order: NEWEST) {
        pageInfo {
          endCursor
          hasNextPage
        }
        edges {
          node {
            name
            tagline
            website
            productLinks {
              type
              url
            }
          }
        }
      }
    }
  `;

  let allPosts: Post[] = [];
  let hasNextPage = true;
  let cursor: string | null = null;
  let retryCount = 0;
  const maxRetries = 3;

  while (hasNextPage && allPosts.length < limit) {
    const variables: { after: string | null; postedAfter: string; postedBefore: string } = {
      after: cursor,
      postedAfter: startOfDay.toISOString(),
      postedBefore: endOfDay.toISOString(),
    };

    console.log(`Fetching posts for ${date.toISOString().split('T')[0]}, cursor: ${cursor}`);

    try {
      const response: Response = await fetch(GRAPHQL_URL, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query, variables }),
      });

      if (response.status === 429) {
        // Rate limited - implement exponential backoff
        if (retryCount < maxRetries) {
          const waitTime = Math.pow(2, retryCount) * 2000; // 2s, 4s, 8s
          console.log(`Rate limited. Waiting ${waitTime}ms before retry ${retryCount + 1}/${maxRetries}`);
          await sleep(waitTime);
          retryCount++;
          continue;
        } else {
          throw new Error(`Rate limit exceeded after ${maxRetries} retries`);
        }
      }

      if (!response.ok) {
        throw new Error(`GraphQL request failed: ${response.status} ${response.statusText}`);
      }

      const result: any = await response.json();

      if (result.errors) {
        console.error("GraphQL errors:", result.errors);
        throw new Error(`GraphQL errors: ${JSON.stringify(result.errors)}`);
      }

      const posts: any = result.data.posts;
      const edges: any[] = posts.edges || [];

      for (const edge of edges) {
        if (allPosts.length >= limit) break;
        
        const node = edge.node;
        
        // Debug logging to understand the data
        const linksCount = node.productLinks?.length || 0;
        console.log(`Post: "${node.name}" | website: ${node.website || 'NULL'} | productLinks: ${linksCount}`);
        
        allPosts.push({
          name: node.name,
          tagline: node.tagline,
          website: node.website,
          productLinks: node.productLinks || [],
        });
      }

      hasNextPage = posts.pageInfo.hasNextPage;
      cursor = posts.pageInfo.endCursor;
      retryCount = 0; // Reset retry count on success

      if (!hasNextPage) break;
      
      // Add delay between pagination requests to avoid rate limiting
      if (hasNextPage) {
        await sleep(1000); // 1 second delay between pages
      }
    } catch (error) {
      if (retryCount < maxRetries && error instanceof Error && error.message.includes('429')) {
        const waitTime = Math.pow(2, retryCount) * 2000;
        console.log(`Error with rate limit. Waiting ${waitTime}ms before retry ${retryCount + 1}/${maxRetries}`);
        await sleep(waitTime);
        retryCount++;
        continue;
      }
      throw error;
    }
  }

  return allPosts;
}

function cleanUrl(url: string): string {
  try {
    const urlObj = new URL(url);
    
    // Remove PH tracking params
    urlObj.searchParams.delete('ref');
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'].forEach(param => {
      urlObj.searchParams.delete(param);
    });

    // Rebuild URL
    let cleaned = `${urlObj.protocol}//${urlObj.hostname}${urlObj.pathname}`;
    const searchParams = urlObj.searchParams.toString();
    if (searchParams) {
      cleaned += `?${searchParams}`;
    }

    // Remove trailing slash
    cleaned = cleaned.replace(/\/$/, '');

    return cleaned;
  } catch {
    return url;
  }
}

// Priority order for productLink types
const LINK_TYPE_PRIORITY: Record<string, number> = {
  'Website': 1,
  'Demo': 2,
  'App Store': 3,
  'Play Store': 4,
};

function collectCandidateUrls(post: Post): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  
  // Add website if it exists
  if (post.website) {
    const cleaned = cleanUrl(post.website.trim());
    const normalized = cleaned.toLowerCase();
    if (!normalized.includes('producthunt.com') && !seen.has(normalized)) {
      candidates.push(cleaned);
      seen.add(normalized);
    }
  }
  
  // Add productLinks sorted by priority
  const sortedLinks = [...post.productLinks].sort((a, b) => {
    const priorityA = LINK_TYPE_PRIORITY[a.type] || 999;
    const priorityB = LINK_TYPE_PRIORITY[b.type] || 999;
    return priorityA - priorityB;
  });
  
  for (const link of sortedLinks) {
    if (link.url) {
      const cleaned = cleanUrl(link.url.trim());
      const normalized = cleaned.toLowerCase();
      if (!seen.has(normalized)) {
        candidates.push(cleaned);
        seen.add(normalized);
      }
    }
  }
  
  return candidates;
}

async function resolveProductHuntRedirect(url: string): Promise<string | null> {
  try {
    // Set a 3 second timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000);
    
    try {
      // Use manual redirect to capture the Location header
      const response = await fetch(url, {
        method: 'HEAD',
        redirect: 'manual',
        signal: controller.signal,
      });
      
      clearTimeout(timeoutId);
      
      const location = response.headers.get('location');
      if (location) {
        const cleaned = cleanUrl(location);
        // Only return if it's not a PH URL
        if (!cleaned.toLowerCase().includes('producthunt.com')) {
          return cleaned;
        }
      }
    } catch (headError) {
      clearTimeout(timeoutId);
      // Fallback to GET if HEAD fails
      const getTimeoutId = setTimeout(() => controller.abort(), 3000);
      try {
        const response = await fetch(url, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
        });
        
        clearTimeout(getTimeoutId);
        
        const location = response.headers.get('location');
        if (location) {
          const cleaned = cleanUrl(location);
          if (!cleaned.toLowerCase().includes('producthunt.com')) {
            return cleaned;
          }
        }
      } catch {
        clearTimeout(getTimeoutId);
      }
    }
    
    return null;
  } catch {
    return null;
  }
}

async function resolveCandidateUrl(url: string): Promise<string | null> {
  try {
    const urlObj = new URL(url);
    
    // If it's already external (not producthunt.com), use it
    if (!urlObj.hostname.includes('producthunt.com')) {
      return url;
    }
    
    // If it's a PH redirect URL, try to resolve it
    if (urlObj.pathname.startsWith('/r/') || urlObj.pathname.startsWith('/posts/')) {
      return await resolveProductHuntRedirect(url);
    }
    
    return null;
  } catch {
    return null;
  }
}

async function getFinalUrl(post: Post): Promise<string | null> {
  const candidates = collectCandidateUrls(post);
  
  if (candidates.length === 0) {
    return null;
  }
  
  // Try each candidate in order
  for (const candidate of candidates) {
    const resolved = await resolveCandidateUrl(candidate);
    if (resolved) {
      const apex = toApexUrl(resolved);
      if (!apex) continue;
      if (apex.toLowerCase().includes('producthunt.com')) continue;
      console.log(`Resolved "${post.name}" to apex: ${apex}`);
      return apex;
    }
  }
  
  return null;
}

function toApexUrl(input: string): string | null {
  try {
    const u = new URL(input);
    const domain = getDomain(u.hostname) || getDomain(input);
    if (!domain) return null;
    const protocol = u.protocol || 'https:';
    return `${protocol}//${domain}`;
  } catch {
    const domain = getDomain(input);
    if (!domain) return null;
    return `https://${domain}`;
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const apiKey = Deno.env.get('PRODUCTHUNT_API_KEY');
    const apiSecret = Deno.env.get('PRODUCTHUNT_API_SECRET');
    
    if (!apiKey || !apiSecret) {
      throw new Error('PRODUCTHUNT_API_KEY and PRODUCTHUNT_API_SECRET must be configured');
    }

    // Get OAuth access token
    const accessToken = await getAccessToken(apiKey, apiSecret);

    const params: FetchParams = await req.json();
    const { date, days, limit } = params;

    console.log(`Fetching posts: date=${date}, days=${days}, limit=${limit}`);

    // Parse date string correctly to avoid timezone issues
    // Input format: "2025-11-08" (YYYY-MM-DD)
    const [year, month, day] = date.split('-').map(Number);
    const startDate = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    
    const allPosts: Array<{ name: string; description: string; url: string }> = [];
    const seenUrls = new Set<string>();

    // Fetch posts for each day
    for (let i = 0; i < days; i++) {
      const currentDate = new Date(startDate);
      currentDate.setUTCDate(currentDate.getUTCDate() - i);

      const dateStr = currentDate.toISOString().split('T')[0];
      console.log(`Processing date: ${dateStr}`);

      // Add delay between days to avoid rate limiting
      if (i > 0) {
        await sleep(2000); // 2 second delay between different days
      }

      const posts = await fetchPostsForDay(accessToken, currentDate, limit);
      const postsWithLinks = posts.filter(p => 
        (p.website && !p.website.includes('producthunt.com')) || 
        (p.productLinks && p.productLinks.length > 0)
      ).length;
      console.log(`Fetched ${posts.length} posts for ${currentDate.toISOString().split('T')[0]} (${postsWithLinks} with potential external URLs)`);

      // Process posts in parallel batches to avoid timeout
      const batchSize = 10;
      for (let j = 0; j < posts.length; j += batchSize) {
        const batch = posts.slice(j, Math.min(j + batchSize, posts.length));
        const resolvedBatch = await Promise.all(
          batch.map(async (post) => {
            try {
              const finalUrl = await getFinalUrl(post);

              if (!finalUrl) {
                console.warn(`Skipping post "${post.name}" - unable to resolve external URL`);
                return null;
              }

              // De-duplicate by URL (case-insensitive)
              const normalizedUrl = finalUrl.toLowerCase();
              if (seenUrls.has(normalizedUrl)) {
                console.log(`Skipping duplicate URL: ${finalUrl}`);
                return null;
              }

              seenUrls.add(normalizedUrl);

              return {
                name: post.name.trim(),
                description: post.tagline.trim(),
                url: finalUrl,
              };
            } catch (error) {
              console.error(`Error processing post "${post.name}":`, error);
              return null;
            }
          })
        );

        // Add non-null results
        resolvedBatch.forEach(result => {
          if (result) allPosts.push(result);
        });
      }

      console.log(`Processed batch, total posts now: ${allPosts.length}`);
    }

    console.log(`Total posts collected: ${allPosts.length}`);
    console.log(`Sample URLs being returned:`, allPosts.slice(0, 3).map(p => ({ name: p.name, url: p.url })));

    return new Response(
      JSON.stringify({ posts: allPosts }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
