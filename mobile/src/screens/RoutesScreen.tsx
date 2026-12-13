import { SearchBoundary } from "../components/SearchBoundary";
import { useMemo, useState } from "react";
import { FlatList, Keyboard, View } from "react-native";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useRouter } from "../navigation";
import {
  Page,
  Field,
  Button,
  Txt,
  Card,
  Notice,
  Loading,
} from "../components/ui";
import { useRuntime } from "../hooks/runtime";
import { useActiveScreen, useDebounced } from "../hooks/query";
import { staticRequest } from "../services/api";
import { MAX_SEARCH_LENGTH, nextCursor, searchTerm, transportId } from "../logic/search";
import { records, route } from "../services/validation";
export default function RoutesScreen(): React.JSX.Element {
  return <SearchBoundary><Content /></SearchBoundary>;
}
function Content(): React.JSX.Element {
  const [q, setQ] = useState("");
  const search = useDebounced(searchTerm(q));
  const { api, demo, archive, sourceKey } = useRuntime();
  const active = useActiveScreen();
  const router = useRouter();
  const data = useInfiniteQuery({
    queryKey: ["routes", search, sourceKey],
    initialPageParam: 0,
    maxPages: 3,
    queryFn: async ({ pageParam, signal }) => {
      const r = await staticRequest(
        `routes:${search}:${pageParam}`,
        () => api.routes(search, pageParam, signal),
        signal,
        demo||archive,
        sourceKey,
      );
      return { ...r, routes: records(r.routes, 50).map(route) };
    },
    getNextPageParam: (last, _all, prev) => nextCursor(last.next_cursor, prev),
    enabled: active,
  });
  const rows = useMemo(() => [...new Map((data.data?.pages.flatMap(p => p.routes) || [])
    .filter(r => transportId(r.route_id)).map(r => [r.route_id, r])).values()], [data.data]);
  return (
    <Page
      title="Find your bus."
      subtitle={archive?"Published Telangana route and stop reference.":"Routes and exact service variants across Telangana."}
      scroll={false}
    >
      <Field
        label="Bus route search"
        value={q}
        onChangeText={setQ}
        maxLength={MAX_SEARCH_LENGTH}
        returnKeyType="search"
        onSubmitEditing={Keyboard.dismiss}
        placeholder="Try 277D, 272I or a service name"
      />
      {data.isFetching && <Loading />}
      {data.error && <Notice text={(data.error as Error).message} error />}
      <FlatList
        data={rows}
        style={{ flex: 1 }}
        removeClippedSubviews={false}
        keyExtractor={(r) => r.route_id}
        keyboardShouldPersistTaps="handled"
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        renderItem={({ item }) => (
          <Card>
            <Txt bold>{item.route_short_name}</Txt>
            <Txt small muted>
              {item.route_long_name}
            </Txt>
            <Button
              title="Explore variant"
              secondary
              onPress={() => {
                Keyboard.dismiss();
                router.push({
                  pathname: "/route/[id]",
                  params: { id: item.route_id },
                });
              }}
            />
          </Card>
        )}
        ListEmptyComponent={
          !data.isFetching ? (
            <Notice text="No matching routes. Check the route number or connection." />
          ) : undefined
        }
        ListFooterComponent={
          data.hasNextPage ? (
            <Button
              title="Load next routes"
              secondary
              disabled={data.isFetchingNextPage}
              onPress={() => void data.fetchNextPage()}
            />
          ) : undefined
        }
      />
    </Page>
  );
}
