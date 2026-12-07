import itertools, networkx as nx, collections
pos=[(r,c) for r in range(2) for c in range(3)]
adj=[(i,j) for i in range(6) for j in range(i+1,6) if abs(pos[i][0]-pos[j][0])+abs(pos[i][1]-pos[j][1])==1]
tab=collections.defaultdict(list)
for lab in itertools.product('AB',repeat=6):
    if lab.count('A')!=3 or lab[0]!='A': continue
    G=nx.Graph(); G.add_nodes_from(range(6)); G.add_edges_from([e for e in adj if lab[e[0]]!=lab[e[1]]])
    b1=G.number_of_edges()-6+nx.number_connected_components(G)  # no triangles in 4-neighbour grid
    same=sum(lab[i]==lab[j] for i,j in adj)
    tab[(same,b1)].append(''.join(lab[:3])+'/'+''.join(lab[3:]))
for k in sorted(tab): print(k, len(tab[k]), tab[k][:3])
