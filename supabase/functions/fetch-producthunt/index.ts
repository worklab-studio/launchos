import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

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
  redirect_url: string | null;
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

async function fetchPostsForDay(token: string, date: Date, limit: number): Promise<Post[]> {
  const startOfDay = new Date(date);
  startOfDay.setHours(0, 0, 0, 0);
  
  const endOfDay = new Date(date);
  endOfDay.setHours(23, 59, 59, 999);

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
            url
          }
        }
      }
    }
  `;

  let allPosts: Post[] = [];
  let hasNextPage = true;
  let cursor: string | null = null;

  while (hasNextPage && allPosts.length < limit) {
    const variables: { after: string | null; postedAfter: string; postedBefore: string } = {
      after: cursor,
      postedAfter: startOfDay.toISOString(),
      postedBefore: endOfDay.toISOString(),
    };

    console.log(`Fetching posts for ${date.toISOString().split('T')[0]}, cursor: ${cursor}`);

    const response: Response = await fetch(GRAPHQL_URL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query, variables }),
    });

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
      allPosts.push({
        name: node.name,
        tagline: node.tagline,
        website: node.website,
        redirect_url: node.url,
      });
    }

    hasNextPage = posts.pageInfo.hasNextPage;
    cursor = posts.pageInfo.endCursor;

    if (!hasNextPage) break;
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

async function resolveRedirectUrl(redirectUrl: string): Promise<string | null> {
  try {
    // Clean the URL first
    const cleaned = cleanUrl(redirectUrl);
    
    // If it's already not a producthunt.com link, return it
    if (!cleaned.includes('producthunt.com')) {
      return cleaned;
    }

    // For Product Hunt URLs, try to follow the redirect with a longer timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000); // 5 second timeout

    try {
      // Use GET instead of HEAD as some servers don't respond to HEAD
      const response = await fetch(redirectUrl, {
        method: 'GET',
        redirect: 'follow', // Follow redirects automatically
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      // Get the final URL after all redirects
      const finalUrl = response.url;
      
      // If we still ended up on Product Hunt, return null
      if (finalUrl.includes('producthunt.com')) {
        console.warn(`Redirect still pointed to PH: ${finalUrl}`);
        return null;
      }

      return cleanUrl(finalUrl);
    } catch (fetchError) {
      clearTimeout(timeoutId);
      console.warn(`Failed to resolve redirect for ${redirectUrl}`);
      return null;
    }
  } catch (error) {
    console.error(`Error resolving redirect for ${redirectUrl}:`, error);
    return null;
  }
}

async function getFinalUrl(post: Post): Promise<string | null> {
  // Prefer website if it exists and is external
  if (post.website && !post.website.includes('producthunt.com')) {
    const cleaned = cleanUrl(post.website);
    // Verify it's a valid URL
    if (cleaned && cleaned.startsWith('http')) {
      return cleaned;
    }
  }

  // Try to resolve redirect_url
  if (post.redirect_url) {
    return await resolveRedirectUrl(post.redirect_url);
  }

  return null;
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

    const startDate = new Date(date);
    const allPosts: Array<{ name: string; description: string; url: string }> = [];
    const seenUrls = new Set<string>();

    // Fetch posts for each day
    for (let i = 0; i < days; i++) {
      const currentDate = new Date(startDate);
      currentDate.setDate(currentDate.getDate() - i);

      console.log(`Processing date: ${currentDate.toISOString().split('T')[0]}`);

      const posts = await fetchPostsForDay(accessToken, currentDate, limit);
      console.log(`Fetched ${posts.length} posts for ${currentDate.toISOString().split('T')[0]}`);

      // Process posts in parallel batches to avoid timeout
      const batchSize = 10;
      for (let j = 0; j < posts.length; j += batchSize) {
        const batch = posts.slice(j, Math.min(j + batchSize, posts.length));
        const resolvedBatch = await Promise.all(
          batch.map(async (post) => {
            try {
              const finalUrl = await getFinalUrl(post);

              if (!finalUrl) {
                console.warn(`Skipping post "${post.name}" - no valid URL`);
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
